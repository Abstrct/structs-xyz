/* Camera cases for harborBattle.mjs --camera. Use fixed steps so the
 * same frame can be examined at all sizes, including a slow renderer. */
import {strict as assert} from 'node:assert';

export async function cameraTrial({read,wait,check,b,w,h,mobile,still}) {
  const step=seconds=>read('x.engine.advance('+seconds+',20)');
  await read('x.engine.renderer.setAnimationLoop(null)');
  const camera=()=>read('[world.yaw,world.tilt,world.zoom]');
  const points=()=>read(`['5-1','5-4','9-506'].map(id=>{
    const n=world.pool.get(id).root.position.clone().project(world.camera);
    return [(1+n.x)/2,((1-n.y)*innerHeight/2-scene.top)/(scene.floor-scene.top)];
  })`);
  for (const [name,dx,dy,zoom] of [['port',1,1,-800],['starboard',-1,-1,-800],['wide',1,1,800]]) {
    await read(`world.center(),world.drag(${w*dx},${h*dy}),world.dolly(${zoom})`);
    await step(1.05);
    const home=await camera();
    await read("trial.fire('block')");
    await wait('!!active');
    await step(.35);
    const launch=await points();
    assert.ok([launch[0],launch[2]].every(([x,y])=>x>.05 && x<.95 && y>.05 && y<.95),
      'Both sides visible at launch '+w+' '+name+' '+JSON.stringify(launch));
    await step(.65);
    const xy=await points();
    await check('camera-'+name);
    const info=w+' '+name+' '+JSON.stringify(xy);
    assert.ok(xy.every(([x,y])=>x>.11 && x<.89 && y>.14 && y<.86),'Clear of controls '+info);
    assert.ok(xy[1][0]-xy[0][0]>.08 && xy[2][0]-xy[1][0]>.11,'Guard between visible opponents '+info);
    if (still) {
      await step(.35);
      assert.deepEqual(await points(),xy,'Reduced motion holds a single camera pose');
    }
    await step(1.25);
    assert.deepEqual(await camera(),home,'Return to the same inspection angle');
  }

  // A press can span the start or end of a scene. A stale release must
  // neither skip the new exchange nor reveal controls beneath the finger.
  await read('world.center(),scene.hide()');
  await step(.15);
  const send=async(type,px=.12)=>{
    const point={x:Math.round(w*px),y:Math.round(h*.48)};
    if (mobile) await b.send('Input.dispatchTouchEvent',{type:'touch'+type,
      touchPoints:type==='End'?[]:[point]});
    else await b.send('Input.dispatchMouseEvent',{...point,button:'left',buttons:type==='End'?0:1,
      type:'mouse'+({Start:'Pressed',Move:'Moved',End:'Released'})[type],clickCount:1});
  };
  if (mobile) {
    const rotate=async(width,height)=>{
      await b.send('Emulation.setDeviceMetricsOverride',{width,height,mobile:true,deviceScaleFactor:1});
      await wait('world.width==='+width+' && world.height==='+height);
      await step(.1);
    };
    // A finger resting on the glass while the player turns the phone
    // must not dismiss the exchange or shift the camera to a new bearing.
    await read("scene.hide(),world.center(),trial.fire('block')");
    await wait('!!active');
    await step(.45);
    const locked=await camera();
    await send('Start');
    await wait('world.holding');
    await rotate(h,w);
    await check('camera-turn-launch');
    await send('End');
    await wait('!world.holding');
    assert.ok(await read('!!active && !scene.hud.hidden'),'Release after rotation must not skip the shot');
    await step(.45);
    await check('camera-turn-guard');
    const xy=await points();
    assert.ok(xy.every(([x,y])=>x>.08 && x<.92 && y>.1 && y<.9) &&
      xy[0][0]<xy[1][0] && xy[1][0]<xy[2][0],'Guard visible after rotation '+JSON.stringify(xy));
    await rotate(w,h);
    await check('camera-turn-back');
    assert.deepEqual(await camera(),locked);
    await step(1.4);
    assert.ok(await read('!active && !world.holding'));
    await read('scene.hide()');
  }
  await send('Start');
  await wait('world.holding');
  await read("trial.fire('block')");
  await wait('!!active');
  await step(.45);
  await send('End');
  await wait('!world.holding');
  assert.equal(await read('!!active && scene.hud.hidden'),true,'Do not apply a pre-attack tap to a new shot');
  await send('Start');
  await wait('world.holding');
  await step(1.95);
  await send('End');
  await wait('!world.holding');
  assert.equal(await read('!active && scene.hud.hidden'),true,'Finishing a shot cancels the pending tap');

  // Take the camera back by dragging during the next attack. The old
  // bearing must not override the new one when the exchange finishes.
  await read("world.drag(-innerWidth,innerHeight),trial.fire('block')");
  await wait('!!active');
  await step(.55);
  const before=await camera();
  await send('Start');
  await send('Move',.26);
  await send('Move',.32);
  await send('End',.32);
  await wait('!world.holding');
  const manual=await camera();
  assert.ok(Math.abs(manual[0]-before[0])>.2,'Can drag during combat');
  await step(.45);
  assert.equal(await read('!!active && scene.hud.hidden'),true);
  await check('camera-manual');
  await step(1.45);
  assert.deepEqual(await camera(),manual,'Keep the user’s new angle');
  await check('camera-restored');
  if (mobile) {
    await read("world.center(),trial.fire('block')");
    await wait('!!active');
    await step(.35);
    const fingers=half=>[-1,1].map((s,i)=>({id:i+1,x:Math.round(w*(.5+s*half)),y:Math.round(h*.48)}));
    for (const [type,half] of [['touchStart',.12],['touchMove',.17],['touchMove',.21]])
      await b.send('Input.dispatchTouchEvent',{type,touchPoints:fingers(half)});
    await wait('world.holding');
    await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await wait('!world.holding');
    const zoom=await camera();
    assert.ok(zoom[2]<.93 && zoom[2]>=.63 && Math.abs(zoom[0])<.02,'Pinch without rotating '+zoom);
    assert.equal(await read('!!active && scene.hud.hidden'),true,'Pinching cannot skip or close the shot');
    await step(2);
    assert.deepEqual(await camera(),zoom,'Keep the new zoom');
  }
  console.log(w+' × '+h+' · combat framing, interrupted taps, manual orbit and camera return passed');
}
