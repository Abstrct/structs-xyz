/* Fixed-step handoff from a shot in flight to the surviving escort's
 * actual controls. Only use in the isolated, paused harbor fixture. */
import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';

// Only remap the two players and their fleet IDs for the isolated commander.
// The hulls, slots, weapon systems, counter order and results are from a
// captured transaction, including a guard that the roster no longer lists.
const receipt=JSON.parse(readFileSync(new URL('../fixtures/attack-tx.json',import.meta.url),'utf8'));
const event=receipt.events.find(e=>e.type==='structs.structs.EventAttack');
const ids={'1-61':'1-340','1-2136':'1-509','9-61':'9-123','9-2136':'9-506'};
const detail=JSON.parse(event.attributes.find(a=>a.key==='eventAttackDetail').value,
  (_,value)=>typeof value==='string' ? ids[value] || value : value);

export async function flightTrial({read,wait,check,w,h,still,tap}) {
  const step=seconds=>read('x.engine.advance('+seconds+',30)');
  const fire=async name=>{
    await read("trial.fire('"+name+"')");
    await wait("!!active");
  };
  const launch=async (name,type)=>{
    // Verify the muzzle against the transformed hull, including recoil.
    // A point somewhere near the centre of the ship isn't a weapon mount.
    const info=await read(`(()=>{
      const m=world.pool.get(active.from.id) || battle.extras.get(active.from.id) || world.pool.get(active.from.location);
      const pos=m.body.geometry.attributes.position;
      const at=m.body.worldToLocal(battle.origin.clone()),v=at.clone();
      let nearest=Infinity;
      for (let i=0;i<pos.count;i++) nearest=Math.min(nearest,v.fromBufferAttribute(pos,i).distanceTo(at));
      const gap=nearest*m.root.scale.x*m.body.scale.x;
      const n=battle.origin.clone().project(world.camera);
      const batch=battle.fire.batch;
      return {id:m.typeId,x:(n.x+1)/2,y:((1-n.y)*innerHeight/2-scene.top)/(scene.floor-scene.top),gap,
        weapon:active.weapon,port:at.toArray(),traces:batch.count,
        falling:Array.from({length:batch.count},(_,i)=>batch.instanceMatrix.array.slice(i*16,(i+1)*16))
          .filter(a=>a[2]===.25).every(a=>a[5]<=a[13]+.0001)};
    })()`);
    const reason=name+' at '+w+' '+(still?'still ':'moving ')+JSON.stringify(info);
    const label={block:'Chimera Missile',planet:'Mass Accelerator',plasma:'Plasma Missile',
      pursuit:'Cloudstrike Missile',bomb:'Plasma Bomb',burst:'Attack Run'}[name] || 'RPTR Missile';
    assert.ok(await read("scene.dock.textContent.includes('"+label+"')"),reason+' · '+label);
    assert.equal(info.id,type,reason);
    assert.ok(info.gap<.055,reason);
    assert.ok(info.x>.025 && info.x<.975 && info.y>.04 && info.y<.96,reason);
    if (name==='bomb') assert.ok(info.falling && info.traces>20 && info.port[1]<0,reason);
    if (name==='plasma') assert.ok(info.port[0]<.4 && info.weapon==='guided',reason);
    if (name==='planet') assert.ok(info.port[0]>1 && info.weapon==='unguided',reason);
  };
  await read('x.engine.renderer.setAnimationLoop(null)');
  await fire('block');
  await read("trial.first=battle.recent,world.pool.get('5-1').flash=1");
  await step(.27);
  await check('flight-salvo');
  await launch('block',1);
  assert.ok(await read("world.pool.get('5-1').fx.uFlash.value===0"),'The guarded flagship must not flash');
  await step(.85);
  assert.equal(await read('world.damage.smoke.count'),12);
  await read('trial.settle(),scene.paint()');
  await step(2.2);
  await check('flight-wing');
  const marker=await read(`(()=>{
    const el=$('[data-k=pin-5-4]'), p=el.getBoundingClientRect();
    const overlap=[...scene.pins.querySelectorAll('button:not([hidden])')].some(a=>{
      const q=a.getBoundingClientRect();
      return a!==el && q.left<p.right && q.top<p.bottom && q.right>p.left && q.bottom>p.top;
    });
    return {text:el.textContent,state:el.dataset.state,valid:!el.hidden && p.top>=scene.top-1 &&
      p.bottom<=scene.floor+1 && p.left>=0 && p.right<=innerWidth+1 && !overlap};
  })()`);
  assert.ok(marker.valid && marker.state==='critical' && marker.text.includes('1 HP'),JSON.stringify(marker));
  await tap('pin-5-4');
  await wait("scene.field?.phase==='unit' && scene.field.source==='5-4'");
  await step(.6);
  await check('flight-orders');
  assert.equal(await read('world.damage.smoke.count'),12,'The inspected escort keeps its fire');
  assert.ok(await read("scene.dock.textContent.includes('Guarding Spearpoint') && !!$('[data-k=order-guard]')"));
  await tap('tab-now');
  await wait("!scene.field && world.wing.length===2");
  await step(.65);
  await read("Object.assign(p.structs.get('5-7'),{online:true,status:7}),f.touch(),scene.paint()");
  for (const [name,type] of [['return',4],['planet',2],['plasma',2],['pursuit',5],['bomb',6],['intercept',7],['burst',3]]) {
    await fire(name);
    await step(.27);
    await launch(name,type);
    await step(.27);
    await launch(name,type);
    const before=await read('battle.actors[1].root.position.x');
    await check('flight-'+name);
    await step(.5);
    if (name==='burst'||name==='bomb') {
      const dx=before-await read('battle.actors[1].root.position.x');
      assert.ok(still?dx===0:dx>.9,'The attacker should advance only in the moving view. Travel was '+dx);
      await check('flight-'+name+'-exit');
    }
    if (name==='burst') assert.equal(await read("scene.dock.querySelector('h2').textContent"),'Skylight lost');
    if (name==='pursuit') {
      assert.ok(await read("battle.extras.get('5-7')?.health===1 && world.damage.smoke.count===24"),
        'Smoke on both the wounded patrol and the extra interceptor');
      await check('flight-hit');
    }
    if (name==='burst') await read('trial.settle()');
    await step(name==='planet'||name==='bomb'?3.4:1.75);
    assert.equal(await read('!!active'),false);
  }
  await check('flight-log-link');
  assert.ok(await read("scene.dock.textContent.includes('Skylight destroyed · Ship log')"));
  await tap('notice');
  await wait("$('.hl-drawer .vy-loss')?.textContent.includes('Skylight')");
  const first=await read('scene.watch.receipts.find(r=>r.height===trial.first.height)?.id');
  assert.ok(first);
  await read("p.structs.get('5-14').health=2,f.touch(),scene.paint()");
  await tap(first);
  await step(1.12);
  await check('flight-replay');
  assert.ok(await read("battle.replaying && battle.extras.get('5-4')?.health===1 && world.damage.smoke.count===12"),
    'Replay uses the original escort and leaves present-day fire out');
  await step(1.8);
  await check('flight-return');
  assert.ok(await read("!battle.loss && !scene.dock.textContent.includes('Skylight destroyed')"));
  assert.ok(await read(`!battle.extras.size && !world.pool.has('5-4') && world.damage.smoke.count===12 &&
    p.structs.get('5-14').health===2 && p.structs.get('5-4').destroyed && !f.orders.length`));

  const packet={result:{events:{'tx.hash':[receipt.txhash]},data:{type:'tendermint/event/Tx',
    value:{TxResult:{height:receipt.height,result:{code:0,events:[
      {type:event.type,attributes:[{key:'eventAttackDetail',value:JSON.stringify(detail)}]},
    ]}}}}}};
  await read('x.live.handle(JSON.stringify('+JSON.stringify(packet)+'))');
  await wait('battle.current?.beats.length===4');
  const sequence=['5-259784','5-262384','5-292354','5-306105'];
  for (const [i,id] of sequence.entries()) {
    await step(.48);
    await check('cross-'+i+'-start');
    assert.equal(await read('active.from.id'),id);
    await step(.55);
    await check('cross-'+i+'-hit');
    assert.equal(await read("battle.extras.get('5-292354').health"),[2,2,2,1][i]);
    if (i===1) assert.ok(await read("scene.dock.textContent.includes('No damage')"));
    if (i===2) {
      assert.equal(await read("battle.extras.get('5-362049').health"),0);
      assert.equal(await read("battle.extras.get('5-306105').health"),3);
      const bomber=()=>read("battle.extras.get('5-306105').root.position.x");
      const position=await bomber();
      await step(2.42-await read('battle.time'));
      assert.equal(await read('active.from.id'),sequence[2]);
      assert.ok(Math.abs(position-await bomber())<.05,'Hold the bomber after its guard is lost');
      await step(.12);
      assert.equal(await read('active.from.id'),sequence[3]);
      // Reduced motion cuts directly to the attack pose over the water.
      const dx=await bomber()-position;
      assert.ok(still ? dx>0 && dx<1.87 : Math.abs(dx)<.05,'Keep the bomber in position to answer');
    } else {
      await step(1);
    }
  }
  await check('cross-end');
  assert.ok(await read("!active && !battle.extras.size && battle.fallen.has('5-362049') && !!battle.loss"));
  await read("trial.clear(),scene.paint()");
  assert.ok(await read("!world.alert && !battle.loss && battle.recent.beats.length===4"),
    'The all-clear retires the loss prompt but keeps the recording');
  console.log(w+' × '+h+' · '+(still?'still':'moving')+' gun mounts, plasma bomb, wing damage, inspection and historical replay passed');
}
