/** A landing must follow an observed homeworld change, never a queued order
 * or the player's saved journal. Stop the frame clock to sample the same
 * instant on touch, desktop and a throttled renderer. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';
import {installLife} from './lifeFixture.mjs';
import {installShift} from './shiftFixture.mjs';

const shots=process.env.STUDIO_CROSSING_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
async function run(site,w,h,mobile,reducedMotion=false) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,reducedMotion,init:'('+offline+')();',
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=expr=>b.evaluate(`(()=>{const $=s=>document.querySelector(s),x=window.__structs,
    f=window.fixture,v=x?.screens().live,g=v?.world;return (${expr})})()`);
  const wait=async expr=>{
    for(let i=0;i<120;i++) {
      assert.deepEqual(b.problems,[]);
      if (await read(expr)) return;
      await sleep(90);
    }
    throw Error(expr+'\n'+await read('document.body.innerText.slice(-700)'));
  };
  const shot=async id=>{
    if (shots) writeFileSync(shots+'/crossing-'+id+'-'+w+'.jpg',await b.shot('jpeg',92));
  };
  const frame=(cmd='',dt=.05)=>read(`(()=>{
    ${cmd}; v.paint(); x.engine.advance(${dt},20);
    const root=g.pool.get('5-1')?.root;
    const p=root?.position.clone().project(g.camera);
    return {phase:g.patrol?.crossing,world:g.shoreId,same:root===f.flag,xyz:root?.position.toArray(),
      hit:p && g.pick((1+p.x)*g.width/2,(1-p.y)*g.height/2),visible:g.project('5-1').visible,
      wake:g.patrol?.wake.mesh.visible,controls:!!$('[data-k="/command/refine"]')};
  })()`);
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); (${installLife})(); (${installShift})(); shiftChapter(2)`);
    await wait("!!$('.voyage[data-mode=command]') && g.patrol && g.anchorage && !g.alarm");
    assert.equal(await read('x.engine.reduceMotion'),reducedMotion);
    const start=await frame("x.engine.renderer.setAnimationLoop(null); f.flag=g.pool.get('5-1').root",.85);
    assert.equal(start.phase,0);
    assert.equal(start.world,'2-80');
    await shot('departure');
    const fresh=await frame('shiftChapter(3)');
    assert.equal(fresh.world,'2-240');
    assert.ok(fresh.same && fresh.controls);
    const pass=await frame('f.touch()',1.35);
    assert.ok(pass.same && pass.controls);
    if (reducedMotion) {
      assert.equal(fresh.phase,0);
      assert.equal(pass.phase,0);
    } else {
      assert.ok(fresh.phase>.94 && fresh.xyz[0]<-7);
      assert.ok(pass.phase<.6 && pass.phase>.5 && pass.xyz[0]>-3 && pass.xyz[2]>-3);
      assert.ok(pass.wake && pass.visible);
      assert.equal(pass.hit,'5-1');
    }
    await shot('arrival');
    const done=await frame('f.touch()',1.85);
    assert.equal(done.phase,0);
    assert.ok(done.same && done.controls);
    assert.equal((await frame('f.touch()')).phase,0,'normal refresh');
    await shot('patrol');
    if (!reducedMotion) {
      assert.equal((await frame('shiftChapter(2); f.p.readHeight-=8')).phase,0,'older reading');
      assert.equal((await frame('f.p.readHeight+=8; shiftChapter(3)')).phase,0,'return from older reading');
      assert.equal((await frame("x.wallet.active.index=f.p.account=1; shiftChapter(2)")).phase,0,'account change');
      assert.equal((await frame("x.wallet.active.index=f.p.account=0; shiftChapter(3)")).phase,0,'returning to commander');
      await read("x.navigate('/live/1-510')");
      await wait("v.watching==='1-510'");
      await read("(shiftChapter(2),x.navigate('/live'))");
      await wait("v.id===f.p.playerId && !!g.anchorage");
      assert.equal((await frame('',.8)).phase,0,'returning from a visit');
      await frame('shiftChapter(3)',3.2);
      await frame("f.p.structs.get('5-1').ambit='water'; f.touch()");
      const berth=await frame('shiftChapter(2)');
      assert.ok(berth.phase>0 && berth.xyz[0]<-7 && berth.xyz[1]<0);
      assert.equal((await frame('sceneLife.arrive()')).phase,0,'defenses take precedence');
      await frame('sceneLife.clear()',2.8);
      await frame("f.p.structs.get('5-1').ambit='space'; f.touch()");
      const before=await frame('shiftChapter(3)',1.2);
      const contact=await frame('sceneLife.arrive()');
      assert.ok(before.phase>0 && !contact.phase && await read('g.alert && g.patrol.intercept>0'));
      assert.ok(Math.hypot(...before.xyz.map((x,i)=>x-contact.xyz[i]))<.25,'intercept jumped away from the crossing');
      await frame('f.touch()',.75);
      await shot('siren');
      await frame('sceneLife.clear()',2.8);
      await frame('shiftChapter(2)',3.2);
      assert.ok((await frame('shiftChapter(3)',1.2)).phase>0);
    }
    // Build while in flight. The animation must never take over the world.
    await read('x.engine.start()');
    const point=await read(`(()=>{const r=$('[data-k="/command/refine"]').getBoundingClientRect();
      return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    if (mobile) {
      await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else for (const type of ['mousePressed','mouseReleased'])
      await b.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
    await wait("$('.hf-hud')?.textContent.includes('Place Greybox') && !g.patrol.crossing");
    assert.equal(await read('f.orders.length'),0);
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · '+(reducedMotion?'still landing':'tracked hull, wake, settled patrol, no replay, mooring')+' and immediate construction');
  } finally {await b.close();}
}
const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  for (const view of [[1360,820,false],[390,844,true],[320,568,true,true]]) await run(site,...view);
} finally {await site.close();}
