/* Local commander, real live feed decoder and 3D renderer. Exercise the
 * interval between a successful attack and a refreshed colony snapshot. */
import {strict as assert} from 'node:assert';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';
import {installLife} from './lifeFixture.mjs';
import {installBattle} from './harborFixture.mjs';
import {cameraTrial} from './harborCamera.mjs';
import {surfaceTrial} from './harborSurface.mjs';
import {pierTrial} from './harborPier.mjs';

const shots=process.env.STUDIO_HARBOR_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});

// Observe displayed beats, including anything played twice between polls.
function observe() {
  const scene=window.__structs.screens().live, world=scene.world;
  const rows=window.battleTrial.rows=[];
  let prior, elapsed=0, guardX;
  function frame() {
    const b=world.battle, a=b?.active;
    if (a) {
      if (a.id!==prior || b.time<elapsed) {
        guardX=undefined;
        rows.push({id:a.id,kind:a.kind,from:a.from.id,to:a.to.id,guard:a.guard?.id,damage:a.damage,
          destroyed:!!(a.guard||a.to).destroyed,miss:a.miss,replay:!!b.replaying,particles:0});
      }
      const current=rows.at(-1);
      if (a.guard && b.time>0) {
        if (!b.landed && scene.dock.textContent.includes('Incoming fire') && !/HP|Intercept/.test(scene.dock.textContent))
          current.aim=true;
        if (b.landed && scene.dock.textContent.includes('Intercept') && scene.dock.textContent.includes('HP'))
          current.result=true;
        const defender=world.pool.get(a.guard.id), target=world.pool.get(a.to.id);
        const x=defender.root.position.x;
        guardX??=x;
        if (Math.abs(x-guardX)>.1) current.moved=true;
        if (x>target.root.position.x && x<world.pool.get(a.from.location).root.position.x &&
            defender.fx.uFlash.value>0 && target.fx.uFlash.value===0) current.covered=true;
      }
      b.root.traverseVisible(mesh=>{
        if (!mesh.isInstancedMesh) return;
        const m=mesh.instanceMatrix;
        if (mesh.count>m.count || !m.array.subarray(0,16*mesh.count).every(Number.isFinite))
          current.invalid=true;
        current.particles=Math.max(current.particles,mesh.count);
      });
      elapsed=b.time;
    }
    prior=a?.id;
    requestAnimationFrame(frame);
  }
  frame();
}

async function run(site,w,h,mobile,still) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,reducedMotion:still,
    init:'('+offline+')();localStorage.setItem("structs.muted","1");',
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=expr=>b.evaluate(`(()=>{
    const $=s=>document.querySelector(s), x=window.__structs, scene=x?.screens().live, world=scene?.world,
      battle=world?.battle, active=battle?.active, f=window.fixture, p=f?.p, trial=window.battleTrial;
    return (${expr});
  })()`);
  const wait=async expr=>{
    for(let i=0;i<200;i++) {
      assert.deepEqual(b.problems,[]);
      const value=await read(expr);
      if (value) return value;
      await sleep(65);
    }
    throw Error('Waiting for '+expr);
  };
  const tap=async key=>{
    // The field adds pins before projecting them. A landscape camera can
    // still be moving when the first projection appears.
    if (key.startsWith('pin-')) await wait(`(async()=>{
      const el=$('[data-k="${key}"]');
      if (!el?.style.transform || el.hidden) return false;
      const a=el.getBoundingClientRect();
      await new Promise(requestAnimationFrame);
      const b=el.getBoundingClientRect();
      return el.isConnected && Math.hypot(a.x-b.x,a.y-b.y)<3;
    })()`);
    const point=await wait(`(()=>{
      const el=$('[data-k="${key}"]');
      if (!el || el.disabled || (el.matches('.hl-pin') && !el.style.transform)) return;
      el.scrollIntoView({block:'nearest'});
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return el.contains(document.elementFromPoint(x,y)) && {x,y};
    })()`);
    if (mobile) {
      await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else for(const type of ['mousePressed','mouseReleased'])
      await b.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
  };
  const check=async name=>{
    if (shots) writeFileSync(shots+'/battle-'+name+'-'+w+'.jpg',await b.shot('jpeg',94));
    assert.equal(await read('location.pathname'),'/live');
    assert.equal(await read('f.orders.length'),0);
    const control=await read(`(()=>{
      const el=$('[data-k=skip-harbor]');
      if (!el || scene.hud.hidden) return true;
      const r=el.getBoundingClientRect();
      return r.width>80 && r.height<=80 && r.left>=0 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1 &&
        el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    })()`);
    assert.ok(control,name+' — readable, reachable return button');
    assert.deepEqual(b.problems,[]);
  };
  const quiet="!active && !battle?.queue.length";
  const hp=()=>read("['5-1','5-4','5-90','5-91'].map(id=>(p.structs.get(id)||f.foes.get(id)).health)");
  const exchange=async (name,expected,repeat=false)=>{
    const start=await read('trial.rows.length'), before=await hp();
    await read(`trial.fire('${name}')`);
    if (repeat) await read("trial.fire('repeat')");
    if (name==='finish' && !still) {
      // A fleet update races the missile. The new hull should only appear
      // after the old one's fall, even if the store updates immediately.
      await wait('active && battle.time>0');
      await read('trial.replaceFlag(),scene.paint()');
      assert.equal(await read("world.pool.get('9-506')?.flag"),'5-90');
    }
    for (let i=0;i<expected.length;i++) {
      await wait(`trial.rows.length===${start+i+1} && active && battle.time>=.97`);
      assert.equal(await read("world.bay.root.visible && $('.voyage').dataset.lens==='home'"),true);
      await check(name+(i?'-'+i:''));
    }
    await wait(quiet);
    const rows=await read('trial.rows.slice('+start+')');
    assert.equal(rows.length,expected.length,'Play each recorded beat exactly once');
    assert.equal(new Set(rows.map(r=>r.id)).size,rows.length,'Unique beat ids even inside one transaction');
    for (const [i,row] of rows.entries()) {
      assert.ok(!row.invalid && row.particles>0,'Emitted finite, visible 3D effects for '+name);
      assert.equal(row.replay,false);
      for (const [field,value] of Object.entries(expected[i])) assert.equal(row[field],value,name+' '+field);
    }
    assert.deepEqual(await hp(),before,'Displaying a receipt must not write back HP');
  };

  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*','ws://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); (${installLife})(); (${installBattle})()`);
    await wait("!!$('.voyage[data-mode=command][data-tab=now][data-lens=home]') && world.wing.length===2 && !!world.patrol");
    assert.equal(await read('x.engine.reduceMotion'),still);
    const rush=process.argv.includes('--rush');
    const review=process.argv.includes('--review');
    const camera=process.argv.includes('--camera');
    const surface=process.argv.includes('--surface');
    const pier=process.argv.includes('--pier');
    const flight=process.argv.includes('--flight');
    if (!camera && !surface && !pier && !review && !rush && !flight) await b.evaluate('('+observe+')()');
    await read('trial.arrive()');
    await wait("world.alarm>.98 && world.pool.has('9-506')");
    await check('arrival');
    if (flight) return await (await import('./harborFlight.mjs')).flightTrial({read,wait,check,w,h,still,tap});
    if (rush) return await (await import('./harborRush.mjs')).rushTrial({read,wait,check,w,h,still,tap,b});
    if (review) return await (await import('./harborReview.mjs')).reviewTrial({read,wait,check,w,h,still,tap,b});
    if (camera) return await cameraTrial({read,wait,check,b,w,h,mobile,still});
    if (surface) return await surfaceTrial({read,wait,check,w,h,still});
    if (pier) return await pierTrial({read,wait,check,w,h,still});
    await read("trial.fire('away'),trial.fire('failed')");
    await sleep(680);
    assert.ok(await read(quiet+' && trial.rows.length===0'),'Arrival, an unrelated attack and a failed transaction cause no shots');

    const block={kind:'shot',from:'5-90',to:'5-1',guard:'5-4',damage:2,destroyed:false};
    await exchange('block',[block],true);
    assert.ok(await read("trial.rows[0].covered"),'The escort moved into the firing lane and took the impact in place of the flagship');
    assert.ok(await read('trial.rows[0].result && (x.engine.reduceMotion || trial.rows[0].aim)'),
      'The guard and HP result are revealed at impact');
    assert.equal(await read('!!trial.rows[0].moved'),!still,'Reduced motion holds the interception pose still');
    assert.deepEqual(await hp(),[6,3,6,2]);
    assert.equal(await read("world.damage.smoke.visible"),false,'No lingering harm before the new HP reading');
    await read("trial.settle(),trial.fire('repeat')");
    await sleep(680);
    assert.ok(await read(quiet+' && trial.rows.length===1'),'A late duplicate cannot restart a shot');
    assert.deepEqual(await hp(),[6,1,6,2]);
    await wait("world.damage.smoke.visible && world.damage.smoke.count===12");
    await check('wounded');

    await tap('Bridge menu');
    await tap('watch-harbor');
    await wait("scene.hud.hidden && world.bay.root.visible");
    await exchange('return',[{kind:'shot',from:'5-4',to:'5-90',damage:2}]);
    await read('trial.settle()');
    await exchange('multi',[{from:'5-1',to:'5-92',damage:0,miss:'evade'},{from:'5-90',to:'5-1',damage:2}],true);
    await read('trial.settle()');
    await exchange('planet',[{from:'5-92',to:'5-14',miss:'planet',damage:0},{kind:'cannon',to:'5-92',damage:1}]);
    await exchange('kill',[{from:'5-1',to:'5-91',damage:2,destroyed:true}]);
    await read('trial.settle()');
    assert.deepEqual(await hp(),[4,1,4,0]);
    assert.ok(await read("scene.hud.hidden"),'Watching is uninterrupted');

    for(const type of ['keyDown','keyUp']) await b.send('Input.dispatchKeyEvent',{type,key:'h',code:'KeyH',windowsVirtualKeyCode:72});
    await wait('!scene.hud.hidden');
    await tap('Log');
    await tap('replay-harbor');
    await wait("battle?.replaying && active?.to.id==='5-91'");
    await check('replay');
    await tap('skip-harbor');
    await wait(quiet+' && !battle.replaying && !scene.hud.hidden');
    assert.deepEqual(await hp(),[4,1,4,0]);

    // A live exchange takes precedence over playback. The visual queue is
    // bounded and Escape cancels the whole queue without losing the log.
    await tap('Log');
    await tap('replay-harbor');
    await wait('battle.replaying && active');
    await read("Array.from({length:7},()=>trial.fire('hit'))");
    await wait("!battle.replaying && active?.from.id==='5-90' && battle.queue.length===3");
    assert.equal(await read('battle.latest'),await read('p.readHeight'));
    for (const type of ['keyDown','keyUp']) await b.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await wait(quiet);
    assert.deepEqual(await hp(),[4,1,4,0]);

    // Lock a target, then receive a real counter followed by an interception.
    // The lock is no longer valid. The attack controls must still be usable.
    await tap('play-battle');
    await wait("world.board.view?.kind==='attack' && !!$('[data-k=pin-5-90]')");
    await tap('pin-5-90');
    await wait("!!$('[data-k=commit-fire]')");
    const bearing=await read('world.drag(36,18),world.dolly(-75),[world.yaw,world.tilt,world.zoom]');
    await exchange('counter',[{kind:'counter',from:'5-4',to:'5-90',damage:1},
      {...block,damage:1,destroyed:true}]);
    await wait("world.board.view?.kind==='attack' && !!$('[data-k=pin-5-90]')");
    assert.equal(await read("$('.voyage').dataset.field"),'attack');
    assert.deepEqual(await read('[world.yaw,world.tilt,world.zoom]'),bearing,'Return to the player’s tactical camera');
    assert.equal(await read("!!$('[data-k=commit-fire]')"),false,'A stale lock must not survive an exchange');
    await tap('pin-5-90');
    await wait("!!$('[data-k=commit-fire]')");
    await check('retarget');
    // Resume during a live shot, before the secondary volley overlay's
    // timer expires. It must not take over after leaving the harbor.
    // Force a paint before the lazy harbor import resolves. Even a single
    // frame of the tactical volley must not replace the field's bearing.
    assert.equal(await read("trial.fire('hit'),scene.paint(),world.tactic"),'battle');
    await wait("!!active && !!$('[data-k=skip-harbor]')");
    await tap('skip-harbor');
    await wait(quiet+" && world.board.view?.kind==='attack' && !scene.field.reader.exchange.shot");
    assert.deepEqual(await read('[world.yaw,world.tilt,world.zoom]'),bearing,'Skipping restores the tactical camera');
    assert.equal(await read("!!$('[data-k=commit-fire]')"),false,'Resuming early clears the old lock');
    // The input handler changes the board immediately. Exhaust is reconciled
    // in the next animation frame, before the new board reaches the screen.
    await b.evaluate('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
    assert.equal(await read("world.damage.smoke.visible"),false,'No smoke left over on the targeting board');

    await tap('tab-home');
    await tap('layer-land');
    await wait("world.board.view?.kind==='planet'");
    await tap('pin-5-14');
    await wait("$('.voyage').dataset.field==='unit'");
    const count=await read('trial.rows.length');
    await read("trial.fire('hit')");
    await sleep(800);
    assert.ok(await read("$('.voyage').dataset.field==='unit' && world.board.view?.kind==='planet' && !active"),
      'An attack cannot interrupt an open unit inspection');
    await tap('Bridge menu');
    await tap('watch-harbor');
    await wait("scene.hud.hidden && world.bay.root.visible && !world.board.view");
    assert.equal(await read('trial.rows.length'),count,'Coming back cannot autoplay a stale battle');
    // The roster deliberately still reports one HP on the dead guard.
    // A later inspection and unrelated packet must not bring it back.
    assert.ok(await read("p.structs.get('5-4').health===1 && !world.pool.has('5-4') && world.wing.length===1 && !world.pins.some(x=>x.id==='5-4')"),
      'The confirmed casualty has no hull, patrol trail or pin despite the delayed roster');
    assert.ok(await read(`p.structs.get('5-1').defenders.includes('5-4') &&
      scene.beats.find(b=>b.id==='fleet').facts.some(([label,value])=>label==='Assigned' && value==='0')`),
      'The fleet report stops counting a dead guard without editing its live assignment');
    await read("f.foes.get('5-90').health=2");
    await exchange('finish',[{from:'5-1',to:'5-90',damage:2,destroyed:true}]);
    if (still) {
      await read('f.touch()');
      await wait("world.alert && !world.pool.has('9-506') && world.radar.visible && world.radar.parent && world.pins.some(x=>x.id==='9-506')");
      assert.equal(await read("x.store.fleets.get('9-506').commandStruct"),'5-90','The raw queue still includes the defeated flagship');
      await check('sweep');
      await read('trial.replaceFlag()');
    }
    await read('trial.settle()');
    await wait("world.pool.get('9-506')?.flag==='5-93'");
    await read('battle.replay()');
    await wait("battle.replaying && battle.time>.99");
    assert.ok(await read("battle.extras.has('5-90') && world.pool.get('9-506')?.flag==='5-93' && !world.pool.get('9-506').root.visible && !world.pool.get('9-506').fx.uFlash.value"),
      'An old exchange cannot hit a replacement in the same fleet');
    await check('replacement');
    await wait(quiet);
    assert.ok(await read("world.pool.get('9-506')?.root.visible && !battle.extras.size"));
    await read('trial.clear()');
    await wait("!world.alert && world.alarm===0 && !world.pool.has('9-506')");
    await check('clear');
    console.log(w+' × '+h+' · '+(still?'reduced motion, delayed cleanup':'live harbor, early replacement')+', guard, hit, miss, cannon, destruction, replay, busy queue, deduplication, retargeting and unit inspection passed');
  } catch(error) {
    if (shots) writeFileSync(shots+'/battle-error-'+w+'.jpg',await b.shot('jpeg',93));
    console.error(await read(`({text:document.body.innerText.slice(-500),rows:trial?.rows,active,queue:battle?.queue?.length,
      time:battle?.time,replay:battle?.replaying,alert:world?.alert,hidden:scene?.hud.hidden})`),b.problems);
    throw error;
  } finally {await b.close();}
}
const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  const width=Number(process.env.STUDIO_HARBOR_WIDTH);
  const views=[[1360,820,false,false],[390,844,true,true],[844,390,true,false],[320,568,true,true]].filter(([w])=>!width || w===width);
  assert.ok(views.length,'Choose STUDIO_HARBOR_WIDTH=1360, 390, 844 or 320');
  for(const view of views) {
    await run(site,...view);
    // A tightly framed portrait view also needs the moving launch, not
    // just the final pose used by the reduced-motion pass.
    if (process.argv.includes('--flight') && view[3]) await run(site,view[0],view[1],true,false);
  }
} finally {await site.close();}
