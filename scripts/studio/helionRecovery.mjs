/* STUDIO_DIST=dist node scripts/studio/helionRecovery.mjs
 * High-DPI mobile layouts in isolated Chrome. Emulate touch, rotation
 * and tab visibility and force WebGL context losses during live play. */
import assert from 'node:assert/strict';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';
import {installLife} from './lifeFixture.mjs';
import {installRaid} from './raidFixture.mjs';
import {installBattle} from './harborFixture.mjs';
import {installShift} from './shiftFixture.mjs';

// Start from a six-slot formation and step down to the harbor or orbit.
// Both views keep the last pad parked. Only orbit mounts the sights.
function loseContext(inOrbit) {
  const e=window.__structs.engine,world=window.__structs.screens().live.world;
  const ext=e.renderer.getContext().getExtension('WEBGL_lose_context');
  if (!ext) throw Error('Context recovery unavailable');
  const live=world.board.slots[0],parked=world.board.slots[5];
  if (!live.lamp.parent || parked.lamp.parent || !!world.overlay.root.parent!==inOrbit)
    throw Error('Unexpected formation at context loss');
  const paint=[...world.pool.values()].map(m=>e.renderer.properties.get(m.body.material).uniforms?.uHullFinish?.value).find(Boolean);
  if (!paint?._listeners?.dispose?.length) throw Error('Expected an uploaded shared hull finish');
  const freed=[];
  const standby=window.__structs.screens().live.standby;
  if (!inOrbit && !standby?.coast) throw Error('Expected parked terrain');
  for (const [name,asset] of Object.entries({mounted:live.lamp.material,lamp:parked.lamp.material,
    icon:parked.icon.material,course:world.overlay.course.geometry,...(standby && {terrain:standby.coast.geometry})})) {
    const count=()=>freed.push(name);
    asset.addEventListener('dispose',count);
    e.canvas.addEventListener('webglcontextrestored',()=>asset.removeEventListener('dispose',count),{once:true});
  }
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Context did not recover')),15000);
    e.canvas.addEventListener('webglcontextlost',()=>{
      try {
        if (paint._listeners.dispose.length) throw Error('A lost renderer still listens to the shared hull finish');
        if (inOrbit) window.raidTrial.fire('incoming');
      } catch (error) {reject(error);}
      setTimeout(()=>ext.restoreContext(),120);
    },{once:true});
    e.canvas.addEventListener('webglcontextrestored',()=>{
      clearTimeout(timer);
      resolve(freed.sort());
    },{once:true});
    ext.loseContext();
  });
}

async function checkColony(read,wait,tap,check) {
  const lose=async()=>{
    await read("window.fixture.ext=e.renderer.getContext().getExtension('WEBGL_lose_context'),window.fixture.ext.loseContext()");
    await wait('e.contextLost');
  };
  const restore=async()=>{
    await read('window.fixture.ext.restoreContext()');
    await wait('!e.contextLost && e.renderer.info.render.frame>3');
    await check();
  };
  // A casualty confirmed under a blank canvas must keep its own alert.
  await tap('tab-now');
  await read(`trial.home(),(${installBattle})(),window.battleTrial.arrive()`);
  await wait("s.tab==='now' && !s.focus && !field && !s.station && !s.deployment && world.alert");
  await lose();
  await read("window.battleTrial.fire('burst')");
  await wait('world.battle?.latest===window.fixture.p.readHeight');
  assert.ok(await read(`e.contextLost && !world.battle.active && world.battle.fallen.has('5-4') &&
    /1 destroyed/.test($('.notice-urgent').textContent)`),'Record the loss without treating it as a witnessed shot');
  await restore();
  assert.ok(await read("!world.battle.active && world.battle.fallen.has('5-4')"));

  // Hold a valid mine preflight until after loss. Keep the real order
  // button and capture its promise so we can await the stale completion.
  await read(`window.battleTrial.settle(),window.battleTrial.releaseEscort(),(${installShift})(),shiftChapter(5)`);
  await tap('tab-home');
  await tap('layer-land');
  await tap('pin-5-14');
  await wait("!!$('[data-k=order-step]:enabled')");
  await read(`(()=>{
    const f=window.fixture,fetch=window.fetch,review=s.review.bind(s);
    f.scans=0;
    s.review=(...args)=>f.review=review(...args);
    window.fetch=async(request,init)=>{
      if (new URL(request.url || request,location.href).pathname==='/structs/production/struct/5-14' && ++f.scans<=2)
        await new Promise(done=>f.releaseScan=done);
      return fetch(request,init);
    };
  })()`);
  await tap('order-step');
  await wait('s.pending && !!window.fixture.releaseScan');
  await lose();
  await read('window.fixture.releaseScan(),window.fixture.review');
  assert.ok(await read('e.contextLost && !s.pending && !window.fixture.orders.length'));
  await tap('order-step',true);
  await read('window.fixture.review');
  assert.equal(await read('window.fixture.scans'),1,'The mounted HUD must not start another scan during loss');
  await restore();
  // The page is already visible again by the time the earlier read
  // resolves. Its old press cannot start the rig or spend charge.
  await read('delete window.fixture.releaseScan');
  await tap('order-step');
  await wait('s.pending && !!window.fixture.releaseScan');
  await read("Object.defineProperty(document,'hidden',{value:true,configurable:true}),document.dispatchEvent(new Event('visibilitychange'))");
  await read("delete document.hidden,document.dispatchEvent(new Event('visibilitychange'))");
  await read('window.fixture.releaseScan(),window.fixture.review');
  assert.ok(await read('!s.pending && !window.fixture.orders.length'));
  await tap('order-step');
  await wait('window.fixture.orders.length===1 && !s.pending');
  assert.deepEqual(await read('window.fixture.orders.flatMap(j=>j.msgs.map(m=>[m.typeUrl,m.value.structId]))'),
    [['/structs.structs.MsgStructActivate','5-14']],'Only a fresh press after recovery may start the mine');
}

async function run(site,w,h,dpr,watch) {
  const mode=watch?'watch':'command';
  const b=await openBrowser({w,h,mobile:true,dpr},{siteBase:site.base,reducedMotion:watch,
    init:'('+offline+')();localStorage.setItem("structs.muted","1");',
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=expr=>b.evaluate(`(()=>{
    const $=s=>document.querySelector(s),x=window.__structs,e=x?.engine,s=x?.screens().live,
      world=s?.world,field=s?.field,stage=field?.stage,trial=window.raidTrial;
    return (${expr});
  })()`);
  const wait=async expr=>{
    for (const end=Date.now()+20000;Date.now()<end;await sleep(65)) {
      assert.deepEqual(b.problems,[]);
      const result=await read(expr);
      if (result) return result;
    }
    throw Error(expr+' · '+await read('document.body.innerText.slice(-500)'));
  };
  const touch=point=>b.send('Input.dispatchTouchEvent',{
    type:point?'touchStart':'touchEnd',touchPoints:point?[point]:[],
  });
  const tap=async(key,disabled=false)=>{
    await touch(await wait(`(()=>{
      const el=$('[data-k="${key}"]');
      if (!el || el.disabled!==${disabled}) return;
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return r.width && r.height && (${disabled} || el.contains(document.elementFromPoint(x,y))) && {x,y};
    })()`));
    await touch();
  };
  const check=async()=>{
    assert.ok(await read('x.txq.paused && !x.pow.settings.enabled && !window.fixture.orders.length'));
    assert.equal(await read('e.renderer.getContext().getError()'),0);
    assert.ok(await read('e.canvas.width*e.canvas.height<=1000000 && devicePixelRatio==='+dpr));
    if (watch) assert.ok(await read(`!field.source && !field.weapon && !field.targets.length &&
      !$('[data-k^=commit-],[data-k^=arm-],[data-k=return]')`));
    assert.deepEqual(b.problems,[]);
  };
  const reset=async inOrbit=>{
    const releases=await read(`(${loseContext})(${inOrbit})`);
    assert.deepEqual(releases,['course','icon','lamp','mounted',...inOrbit?[]:['terrain']]);
    await wait('!e.contextLost && !world.holding && e.renderer.info.render.frame>3');
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)},${watch}); (${installTactics})(); (${installLife})(); (${installRaid})();`);
    await wait(`!!$('.voyage[data-mode=${mode}] [data-k=tab-fleet]')`);
    assert.equal(await read('e.reduceMotion'),watch);
    await read('trial.arrive()');
    await tap('tab-fleet');
    await wait("!!stage && !!$('.hr-strip') && !!field.arena && !field.request");
    await tap('pin-5-4');
    await wait('!!world.overlay?.root.parent');
    if (!watch) {
      await tap('pin-5-89');
      await wait("!!$('[data-k=commit-fire]:enabled') && world.overlay.course.visible");
    }
    await tap('raid-surface');
    await wait('world.board.active===6 && world.pool.has("5-96")');
    await check();

    // Park the last two slots and the aiming overlay. A press begun on
    // the rig must not open a unit view on the other side of recovery.
    await tap('tab-home');
    await tap('layer-land');
    await wait("world.board.view?.kind==='planet' && world.pool.has('5-14') && !world.overlay.root.parent");
    await touch(await wait(`(()=>{
      const body=world.pool.get('5-14').body;
      const p=body.localToWorld(body.geometry.boundingBox.getCenter(body.position.clone())).project(world.camera);
      for (const dx of [0,-12,12,-24,24]) for (const dy of [0,-12,12,-24,24]) {
        const x=Math.round(innerWidth*(1+p.x)/2)+dx,y=Math.round(innerHeight*(1-p.y)/2)+dy;
        if (document.elementFromPoint(x,y)===$('.hl-world') && world.pick(x,y)==='5-14') return {x,y};
      }
    })()`));
    await wait('world.holding');
    await reset(false);
    await touch();
    assert.equal(await read('field.phase'),'browse');
    await tap('tab-fleet');
    await tap('raid-surface');
    await wait('world.board.active===6 && !!world.board.slots[5].lamp.parent');
    await tap('raid-orbit');
    await wait("!!$('[data-k=pin-5-88]') && !field.source && !field.targets.length");
    await check();

    // Hold the same countershot across both orientations, even on a
    // software renderer. Screen dimensions stay in CSS pixels.
    await read("e.renderer.setAnimationLoop(null),trial.fire('counter')");
    const id=await wait("stage.beat?.kind==='counter' && stage.beat.id");
    await read('e.advance(.4,20)');
    for (const [width,height] of [[h,w],[w,h]]) {
      await b.send('Emulation.setDeviceMetricsOverride',{width,height,mobile:true,deviceScaleFactor:dpr});
      await wait(`world.width===${width} && world.height===${height}`);
      await read('e.advance(.1,20)');
      assert.equal(await read('stage.beat?.id'),id);
      assert.equal(await read('stage.vertical'),height>width);
      assert.ok(await read(`['5-4','5-88'].every(id=>{
        const p=world.pool.get(id).root.position.clone().project(world.camera);
        return Math.abs(p.x)<1 && Math.abs(p.y)<1 && Math.abs(p.z)<1 &&
          !world.pick((p.x+1)*innerWidth/2,(1-p.y)*innerHeight/2);
      })`),'the shot stays visible and targeting remains suspended');
      await check();
    }
    await read("Object.defineProperty(document,'hidden',{value:true,configurable:true}),document.dispatchEvent(new Event('visibilitychange'))");
    assert.ok(await read('!stage.beat && !field.queue.length'));
    await read("trial.settle(),delete document.hidden,document.dispatchEvent(new Event('visibilitychange')),e.start()");
    await wait(`!stage.beat && !field.awaiting.size && !field.request && !!$('.hr-strip') &&
      world.pool.get('5-4')?.health===2 && world.pool.get('5-88')?.health===1`);
    await check();

    // The receipt arrives after the renderer has stopped. Keep the
    // confirmed damage while the read model still reports the old HP.
    await tap('pin-5-4');
    if (!watch) {
      await tap('pin-5-89');
      await wait("!!$('[data-k=commit-fire]:enabled')");
    }
    await wait("!!world.overlay.root.parent && field.arena?.structs.has('5-1') && !field.request");
    await reset(true);
    await wait(`!stage.beat && field.awaiting.get('5-1')===4 && world.pool.get('5-1')?.health===4`);
    assert.equal(await read("window.fixture.p.structs.get('5-1').health"),6);
    assert.ok(await read("!field.targets.length && !$('[data-k=commit-fire]') && !s.pending"));
    await read('trial.settle()');
    await wait("!field.awaiting.size && !field.request && world.pool.get('5-1')?.health===4");
    await check();
    if (!watch) await checkColony(read,wait,tap,check);
    console.log(w+' × '+h+' @ '+dpr+'× · '+mode+(watch?' with reduced motion':' with interrupted mine and home loss')+
      ' · recovery, rotation and hidden volley passed');
  } finally {await b.close();}
}

const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  await run(site,390,844,3,false);
  await run(site,360,740,2,true);
} finally {await site.close();}
