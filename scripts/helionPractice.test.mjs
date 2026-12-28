/** Rehearsal outcomes run in memory. Browser checks exercise real input,
 * targeting and playback with the same handoff between the two orbits. */
import assert from 'node:assert/strict';
import {setup,types} from './studio/landfall.mjs';
import {installTactics} from './studio/bridgeFixture.mjs';
import {installLife} from './studio/lifeFixture.mjs';
import {installRaid} from './studio/raidFixture.mjs';

import {installShift} from './studio/shiftFixture.mjs';
import {installGuardTrial} from './studio/guardFixture.mjs';

function world() {
  const packets=[];
  const x={
    live:{handle:s=>packets.push(JSON.parse(s))},
    store:{players:new Map(),fleets:new Map(),homeOf:new Map()},
    txq:{jobs:[]},pow:{settings:{}},wallet:{emit(){}},
    empire:{players:new Map(),emit(){},charge:()=>40},navigate(){},
    screens:()=>({command:{paint(){}},live:{choose:tab=>assert.equal(tab,'now')}}),
  };
  globalThis.window={__structs:x,fetch:()=>assert.fail('No external reads')};
  setup(types);
  const {p}=window.fixture;
  x.empire.commander=p;
  installTactics();installLife();
  return {x,p,packets};
}
function practice() {
  const {x,p,packets}=world();
  installRaid(types);
  const trial=window.raidTrial;
  const order=(ship,weapon='primaryWeapon',target='5-90')=>{
    const value={operatingStructId:ship,targetStructId:[target],weaponSystem:weapon};
    return x.txq.enqueue({typeUrl:'/structs.structs.MsgStructAttack',value},{
      playerId:p.playerId,account:p.account,review:{order:{kind:'fire',id:ship,planet:p.planetId,targets:[target],weapon}},
    });
  };
  const shoot=(ship,weapon)=>{
    const job=order(ship,weapon);
    const value=job.msgs[0].value;
    const before=window.fixture.foes.get('5-90').health;
    trial.defend(value);
    assert.equal(job.status,'success');
    assert.equal(window.fixture.foes.get('5-90').health,before);
    assert.throws(()=>trial.defend(value));
    const remaining=trial.settleDefense();
    assert.equal(remaining,before-2);
    assert.equal(job.events[0].type,'EventAttack');
    assert.equal(job.events[0].data.eventAttackShotDetail[0].targetCountered,remaining>0);
    assert.throws(()=>trial.settleDefense());
    assert.throws(()=>trial.defend(value));
    return [p.structs.get(ship).health,remaining];
  };
  return {p,trial,packets,order,shoot};
}

for (const stay of [true,false]) {
  const {p,trial,packets,order,shoot}=practice();
  trial.sail();trial.arrive();
  window.fixture.away(true);
  if (stay) {
    for (let i=0;i<5;i++) {
      trial.fire({operatingStructId:'5-4',targetStructId:['5-89'],weaponSystem:'primaryWeapon'});
      trial.settle();
    }
    assert.equal(p.raid.status,'waiting');
    trial.win();
  } else trial.recall();
  trial.home();
  const before=packets.length;
  const v=order('5-1').msgs[0].value;
  assert.throws(()=>trial.defend(v),'No visitor over the pier yet');
  window.sceneLife.arrive();
  assert.equal(p.ore,stay?10:2);
  assert.ok(p.steps.get('5-14').underRaid);
  assert.throws(()=>trial.defend({...v}),'Only the approved message can be played');
  assert.throws(()=>trial.defend(order('5-1','primaryWeapon','5-89').msgs[0].value));
  assert.throws(()=>trial.defend(order('5-2').msgs[0].value),'The battleship needs its Space weapon');
  assert.equal(packets.length,before);
  assert.deepEqual(shoot('5-1'),[4,4]);
  assert.deepEqual(shoot('5-1'),[2,2]);
  assert.deepEqual(shoot('5-1'),[2,0]);
  assert.equal(packets.length,before+3);
  assert.equal(p.ore,stay?10:2);
  assert.equal(p.planet.Planet.locationListStart,'');
  assert.equal(p.steps.get('5-14').underRaid,false);
  assert.equal(p.steps.get('5-14').solvedToday,false);
  assert.equal(p.steps.get('5-14').progress,2);
  assert.ok(window.__structs.txq.paused && !window.__structs.pow.settings.enabled);
}
{
  const {p,trial,order,shoot}=practice();
  trial.sail();trial.arrive();trial.recall();trial.home();
  window.sceneLife.arrive();
  assert.deepEqual(shoot('5-4'),[1,4]);
  assert.deepEqual(shoot('5-4'),[0,2]);
  assert.equal(p.fleet.space[0],'');
  assert.throws(()=>trial.defend(order('5-4').msgs[0].value));
  assert.deepEqual(shoot('5-2','secondaryWeapon'),[3,0]);
  assert.equal(p.ore,2);
}
console.log('Two fronts · recall, raid haul, counterfire, escort loss, alternate ship and resuming the same unfinished step passed.');

{
  const {x,p,packets}=world(), f=window.fixture;
  installShift(types);
  installGuardTrial(types,queueMicrotask);
  const post=(action,value)=>f.stageOrder(x.txq.enqueue({typeUrl:'/structs.structs.MsgStruct'+action,value},{}));
  const build=type=>post('BuildInitiate',{operatingAmbit:'land',slot:0,structTypeId:type});
  const drill=()=>window.shiftChapter(6);
  for (const [type,remaining,attacker] of [[0,0,3],[8,1,3],[9,2,3],[10,1,2]]) {
    drill();
    let escort;
    const target=p.structs.get('5-15');
    assert.equal(p.fleet.land[0],'');
    if (type) {
      build(type);
      escort=p.structs.get(p.fleet.land[0]);
      assert.equal(escort.built,false);
      await Promise.resolve();
      assert.equal(escort.built,true);
      assert.equal(escort.online,false);
      post('Activate',{structId:escort.id});
      post('DefenseSet',{defenderStructId:escort.id,protectedStructId:target.id});
      assert.deepEqual(target.defenders,[escort.id]);
    }
    const count=f.orders.length;
    const run=f.guardTrial.flyby();
    assert.ok(p.steps.get(target.id).underRaid);
    assert.ok(await run);
    assert.equal(await f.guardTrial.flyby(),undefined);
    const event=packets.at(-1).result.data.value.TxResult.result.events[0];
    const attack=JSON.parse(event.attributes[0].value);
    const shot=attack.eventAttackShotDetail[0];
    assert.equal(shot.targetStructId,target.id);
    assert.equal(shot.blocked,!!escort);
    assert.equal(shot.blockedByStructId,escort?.id);
    assert.equal(shot.eventAttackDefenderCounterDetail.length,type===10?1:0);
    assert.equal(escort?.health || 0,remaining);
    assert.equal(f.foes.get(attack.attackerStructId).health,attacker);
    assert.equal(target.health,escort?6:4);
    assert.equal(p.steps.get(target.id).underRaid,false);
    assert.equal(p.steps.get(target.id).progress,5);
    assert.equal(f.orders.length,count);
    assert.deepEqual(x.txq.jobs,[]);
  }
  // A Space guard can answer without intercepting on Land. It can
  // also answer alongside the Land guard. Compare the two outcomes.
  for (const combined of [false,true]) {
    drill();
    const defend=id=>post('DefenseSet',{defenderStructId:id,protectedStructId:'5-15'});
    defend('5-4');
    if (combined) {
      build(10);
      await Promise.resolve();
      post('Activate',{structId:p.fleet.land[0]});
      defend(p.fleet.land[0]);
    }
    assert.ok(await f.guardTrial.flyby());
    assert.equal(p.structs.get('5-4').health,types[3].maxHealth);
    assert.equal(p.structs.get('5-15').health,combined?6:4);
    assert.equal(f.foes.get('5-406').health,combined?1:2);
  }
  drill();
  const load=p.structsLoad;
  build(9);
  post('BuildCancel',{structId:p.fleet.land[0]});
  await Promise.resolve();
  assert.equal(p.fleet.land[0],'');
  assert.equal(p.structsLoad,load);
  assert.equal(post('Move',{structId:'5-1',ambit:'air',slot:0}),false);
  assert.deepEqual(x.txq.jobs,[]);
  const interrupted=f.guardTrial.flyby();
  drill();
  build(8);
  window.shiftChapter(0);
  assert.equal(await interrupted,undefined);
  assert.equal(p.fleet.land[0],'');
  assert.equal(p.structsLoad,1300000n);
  assert.equal(p.structs.get('5-15').health,6);
  assert.equal(packets.length,6);
}
console.log('Guard drill · exposed rig, three interceptors, cross-layer and combined return fire, interrupted flight and discarded build passed.');
