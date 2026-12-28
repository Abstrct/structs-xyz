/* A fourth machine outside the default harbor view. A roster refresh
 * can arrive before the hit, while the cannon replies, or after a replay. */
import {strict as assert} from 'node:assert';

export async function pierTrial({read,wait,check,w,h,still}) {
  const step=seconds=>read('x.engine.advance('+seconds+',20)');
  const fire=async name=>{
    await read("trial.fire('"+name+"')");
    await wait('!!active');
  };
  await read(`x.engine.renderer.setAnimationLoop(null),
    f.unit(18,{ambit:'land',slot:3,online:true,materialized:true,status:7,health:4}),f.touch(),scene.paint()`);
  await step(.55);
  assert.equal(await read("world.pool.has('5-18')"),false);
  const take=async (name,kind,left,center=['5-15',6])=>{
    await check('pier-'+name);
    const frame=await read(`(()=>{
      const pads=[...world.pool,...battle.extras].filter(([,m])=>m.typeId>=14 && m.root.visible)
        .map(([id,m])=>{
          const p=m.root.position.clone(),{x,z}=p;
          p.y+=m.height*m.root.scale.x*.6;
          p.project(world.camera);
          return {id,x,z,hp:m.health,u:(1+p.x)/2,v:((1-p.y)*innerHeight/2-scene.top)/(scene.floor-scene.top)};
        }).sort((a,b)=>a.x-b.x);
      const safe=[battle.fire.batch,battle.fire.metal,world.damage.smoke].every(m=>
        m.count<=m.instanceMatrix.count && m.instanceMatrix.array.subarray(0,16*m.count).every(Number.isFinite));
      return {pads,safe,kind:active?.kind,target:active?.to.id};
    })()`);
    const info=name+' '+w+' '+JSON.stringify(frame);
    assert.ok(frame.safe,info);
    assert.equal(frame.kind,kind,info);
    assert.deepEqual(frame.pads.map(m=>[m.id,m.hp,m.x,m.z]),[
      left && [...left,-4,.3],center && [...center,0,1.1],['5-19',6,4,.3],
    ].filter(Boolean),info);
    if (kind) {
      const target=frame.pads.find(m=>m.id===(kind==='cannon'?'5-19':frame.target));
      assert.ok(target && target.u>.07 && target.u<.93 && target.v>.1 && target.v<.9,info);
    } else assert.equal(await read('battle.extras.size'),0,info);
    if (kind==='cannon') {
      // Check against actual vertices of the rotating turret, even when
      // a replay is the only thing happening under a clear sky.
      const gap=await read(`(()=>{
        const gun=world.pool.get('5-19').body;
        const o=gun.worldToLocal(battle.origin.clone()),v=o.clone(),p=gun.geometry.attributes.position;
        let nearest=Infinity;
        for(let i=0;i<p.count;i++) nearest=Math.min(nearest,v.fromBufferAttribute(p,i).distanceTo(o));
        return nearest;
      })()`);
      assert.ok(gap<.064,name+' muzzle is off the barrel by '+gap);
      const y=await read('((1-battle.aim.clone().project(world.camera).y)*innerHeight/2-scene.top)/(scene.floor-scene.top)');
      assert.ok(y>.12 && y<.88,name+' return target under controls at '+y);
    }
  };
  await fire('breach');
  await step(.65);
  await take('breach','shot',['5-18',still?2:4]);
  assert.equal(await read('battle.lane'),'pier');
  await step(.45);
  await take('hit','shot',['5-18',2]);
  assert.ok(await read("world.damage.smoke.visible && p.structs.get('5-18').health===4"));
  await read('trial.settle(),scene.paint()');
  await step(1.46);
  await take('reply','cannon',['5-18',2]);
  assert.equal(await read('world.damage.smoke.count'),12);
  await step(1.9);
  await take('aftermath',undefined,['5-18',2]);
  assert.ok(await read("world.damage.smoke.visible && !world.pool.get('5-18').flash"));
  assert.ok(await read("!$('.notice-urgent').textContent && $('.tb-notices').dataset.state==='urgent'"),
    'The live exchange replaces its banner and preserves the unread alert');
  await read("p.structs.get('5-14').health=4,f.touch(),scene.paint()");
  await fire('collapse');
  await step(1);
  await read('trial.settle(),scene.paint()');
  await step(3.6);
  await take('critical',undefined,['5-14',2]);
  assert.equal(await read('world.damage.smoke.count'),12);
  assert.equal(await read(`$('[data-k=pin-5-14][data-state=critical] b')?.textContent`),'2 HP',
    'The critical hull reading takes precedence over production credit');
  await fire('collapse');
  await step(.65);
  await take('rig','shot',['5-14',still?0:2]);
  await step(.43);
  await take('loss','shot',['5-14',0]);
  assert.ok(await read("battle.ruin && world.pool.get('5-14').root.rotation.x===0"));
  assert.equal(await read("world.pool.get('5-14').root.scale.y<2.79"),!still);
  await step(1.9);
  await take('clear','cannon');
  assert.ok(await read("battle.ruin.x===-4 && battle.fire.metal.count>=13"));
  await step(1.9);
  await take('vacancy',undefined,['5-18',2]);
  assert.equal(await read("$('.notice-urgent').textContent"),'');
  assert.ok(await read("!world.pool.has('5-14') && battle.fallen.has('5-14') && !p.structs.get('5-14').destroyed"));
  assert.ok(await read("!scene.dock.textContent.includes('Visit extractor') && scene.dock.textContent.includes('Visit refinery')"),
    'Now follows the surviving run while the roster still lists the wreck');
  await read(`trial.settle(),f.unit(14,{id:'5-214',ambit:'land',slot:0,online:true,materialized:true,status:7}),
    f.touch(),scene.paint()`);
  await step(1.4);
  const replacement=['5-214',6];
  await take('replacement',undefined,replacement);
  assert.equal(await read('world.damage.smoke.visible'),false);
  await read('trial.clear(),scene.paint()');
  await step(2.9);
  assert.equal(await read('world.alarm'),0);
  await read(`$('[data-k=Log]').click(),$('[data-k=replay-harbor]').click()`);
  await step(.64);
  await take('replay','shot',['5-14',still?0:2]);
  await step(2.45);
  await take('replay-reply','cannon');
  assert.ok(await read("battle.replaying && p.structs.get('5-214').health===6"));
  await step(1.95);
  await take('return',undefined,replacement);
  assert.equal(await read('world.alarm'),0);
  await read('trial.arrive(),scene.paint()');

  // The refreshed roster can beat the first frame of the shot.
  await read(`p.structs.get('5-15').health=2,trial.fire('factory'),trial.settle(),
    f.unit(15,{id:'5-215',ambit:'land',slot:1,online:true,materialized:true,status:7}),
    f.touch(),scene.paint()`);
  await wait('!!active');
  await step(.65);
  await take('factory','shot',replacement,['5-15',still?0:2]);
  assert.ok(await read("battle.extras.has('5-15') && !world.pool.get('5-215').root.visible"));
  await step(2.38);
  await take('factory-reply','cannon',replacement,null);
  assert.equal(await read('battle.ruin.x'),0);
  await step(1.95);
  await take('factory-return',undefined,replacement,['5-215',6]);
  assert.equal(await read('world.damage.smoke.visible'),false);
  // Only the original battery should ever animate the old reply.
  await read(`p.structs.get('5-19').destroyed=true,
    f.unit(19,{id:'5-219',ambit:'land',slot:2,online:true,materialized:true,status:7}),
    f.touch(),scene.paint(),$('[data-k=Log]').click(),$('[data-k=replay-harbor]').click()`);
  await step(3.09);
  await check('pier-new-gun');
  assert.ok(await read(`battle.replaying && active.kind==='cannon' && world.pool.has('5-219') &&
    !world.pool.has('5-19') && battle.origin.clone().project(world.camera).x < -1 &&
    world.pool.get('5-219').health===6`));
  await step(1.95);
  await read(`x.notify({source:'Defense',level:'urgent',text:'Grid offline'}),trial.fire('hit')`);
  await wait('!!active');
  await step(.4);
  assert.ok(await read("$('.notice-urgent').textContent==='Grid offline' && $('.notice-urgent').offsetHeight>0"),
    'An unrelated alert remains visible');
  console.log(w+' × '+h+' · fourth pad, critical damage, collapse, cannon, late and early replacement and replay passed');
}
