/* Stopped-clock harbor tests for units below the flight path. */
import {strict as assert} from 'node:assert';

export async function surfaceTrial({read,wait,check,w,h,still}) {
  const step=s=>read('x.engine.advance('+s+',20)');
  await read('x.engine.renderer.setAnimationLoop(null)');
  const turn=Number(process.env.STUDIO_HARBOR_TURN || 0);
  if (turn) {
    await read(`world.drag(${turn*w},${turn*h}),world.dolly(-800)`);
    await step(1);
  }
  for (const [name,lane,answer] of [['armor','road'],['strait','mixed'],['channel','channel','counter'],
      ['coast','shore','cannon'],['launch','mixed'],['barrage','road','cannon'],['shore','shore','cannon']]) {
    await read("trial.fire('"+name+"')");
    await wait('!!active');
    for (const part of answer?[name,answer]:[name]) {
      const kind=part===name?'shot':answer;
      assert.equal(await read('active.kind'),kind);
      const shot=part===name?part:name+'-'+part;
      const sample=()=>read(`(()=>{
        const project=p=>{
          const n=p.clone().project(world.camera);
          return [(1+n.x)/2,((1-n.y)*innerHeight/2-scene.top)/(scene.floor-scene.top)].map(t=>+t.toFixed(3));
        };
        const points=[active.from,active.to,active.guard].filter(Boolean).map(a=>{
          const m=world.pool.get(a.typeId?a.id:battle.current.cannon) || battle.extras.get(a.id);
          const p=m.root.position.clone();
          if (m.typeId>=14) p.y+=m.height*m.root.scale.x*.6;
          const v=p.clone().project(world.camera);
          world.ray.setFromCamera(v,world.camera);
          const other=[...world.pool.values(),...battle.extras.values()].filter(n=>n!==m && n.root.visible);
          const hit=world.ray.intersectObjects(other.map(n=>n.body),false)[0];
          const behind=hit && hit.distance<world.camera.position.distanceTo(p)-.1;
          return {id:m.typeId,xy:project(p),x:p.x,z:p.z,
            hidden:behind?other.find(n=>n.body===hit.object).typeId:0};
        });
        const batch=battle.fire.batch;
        return {points,origin:project(battle.origin),end:project(battle.end),damage:active.damage,
          lane:battle.lane,weapon:active.weapon,count:batch.count,capacity:batch.instanceMatrix.count,
          finite:batch.instanceMatrix.array.subarray(0,batch.count*16).every(Number.isFinite)};
      })()`);
      await step(.55);
      await check(shot+'-firing');
      const early=await sample();
      await step(.4);
      await check(shot+'-landed');
      const late=await sample();
      for (const frame of [early,late]) {
        const {points,origin,end,count,capacity,finite,weapon,damage}=frame;
        const info=shot+' at '+w+' '+JSON.stringify(frame);
        assert.equal(frame.lane,lane);
        assert.ok(finite && count>0 && count<=capacity,info);
        const [from,to,guard]=points;
        for (const {id,xy:[x,y],z,hidden} of points) {
          assert.ok(!hidden && x>.085 && x<.915 && y>.12 && y<.88,'Visible actors '+info);
          if (id>=8 && id<14) assert.equal(z< -2.5,id>=11,'On the correct side of the pier '+info);
        }
        for (const [x,y] of [origin,end])
          assert.ok(x>.04 && x<.96 && y>.04 && y<.96,'Visible fire '+info);
        if (guard) assert.ok(guard.x>to.x+.8 && guard.x<from.x-.8,'Guard separates opponents '+info);
        assert.equal(damage,guard?.id===9 || kind!=='shot'?1:2);
        if (kind!=='cannon') assert.equal(weapon,from.id===8?'unguided':'guided');
        if (from.id===8) assert.ok(origin[0]<from.xy[0],'Artillery fires from its forward barrel');
        if (lane==='channel') assert.ok(Math.abs(from.xy[0]-to.xy[0])>.24,info);
      }
      if (still) assert.deepEqual(early,late,'Reduced motion holds the same composition');
      else if (late.points[2]) assert.ok(Math.abs(early.points[2].x-late.points[2].x)>.035,'Guard moves into position');
      await step(1.2);
    }
    assert.equal(await read('!!active || battle.extras.size>0'),false);
    await step(.55);
  }
  console.log(w+' × '+h+' · land and sea intercepts, artillery, launch, shoreline, counterfire and planetary batteries passed');
}
