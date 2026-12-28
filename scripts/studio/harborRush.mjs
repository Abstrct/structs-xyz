/* Fixed-step wire stress. Use real receipts in a private, paused commander
 * and keep the roster behind the losses until playback catches up. */
import {strict as assert} from 'node:assert';

export async function rushTrial({read,wait,check,w,h,still,tap,b}) {
  const step=seconds=>read('x.engine.advance('+seconds+',20)');
  const turn=()=>b.evaluate('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
  const quiet='!active && !battle.queue.length && !battle.extras.size';
  await read("x.engine.renderer.setAnimationLoop(null),trial.fire('block')");
  await wait('!!active');
  await step(.45);
  await read(`trial.paint=scene.paint,trial.paints=0,scene.paint=function(){trial.paints++;trial.paint.call(scene)},
    trial.settle(),trial.fire('burst'),trial.loss=p.readHeight,
    Array.from({length:6},()=>trial.fire('miss')),trial.fire('repeat')`);
  await wait('battle.latest===p.readHeight');
  assert.equal(await read('scene.paint=trial.paint,trial.paints'),0,'Coalesce the block before repainting');
  await step(.18);
  await check('rush-guard');
  const guard=await read(`[world.pool.get('5-4').root.visible,active.guard?.id,battle.queue.length,
    battle.queue.map(v=>v.height),scene.dock.textContent]`);
  assert.ok(guard[0] && guard[1]==='5-4','A later death cannot erase a guard in mid-interception');
  assert.ok(guard[2]<=3 && guard[4].includes('queued'),'Show the bounded backlog');
  assert.doesNotMatch(guard[4],/#\d+/,'Keep block numbers out of the fight');
  assert.equal(guard[3][0],await read('trial.loss'),'Keep the fatal shot ahead of interchangeable misses');
  await step(1.56);
  await check('rush-impact');
  assert.ok(await read("active?.projectiles===3 && battle.landed && active.to.destroyed"));
  await step(2.65);
  await check('rush-current');
  assert.ok(await read("battle.current?.height===p.readHeight && !world.pool.has('5-4')"),
    'The latest exchange is already on screen, and the guard is gone');
  await step(2.15);
  await read('f.touch(),scene.paint()');
  assert.ok(await read(quiet+" && p.structs.get('5-4').health===1 && !world.pool.has('5-4')"));
  await wait("scene.watch.receipts.some(r=>r.line.includes('destroyed 5-4'))");
  await tap('Log');
  await turn();
  await check('rush-log');
  assert.ok(await read("$('.hl-drawer').textContent.includes('destroyed 5-4')"));
  const loss=await read("scene.watch.receipts.find(r=>r.height===trial.loss).id");
  assert.ok(await read(`$('[data-k="${loss}"]').textContent.includes('Skylight destroyed')`));
  assert.equal(await read(`$('.hl-drawer [data-k^="shot:"]').dataset.k`),loss,
    'A lost escort stays ahead of a page of misses');
  await tap(loss);
  await step(.55);
  assert.ok(await read("battle.replaying && battle.current.height===trial.loss && battle.extras.has('5-4')"));
  await check('rush-loss-replay');
  await step(2.15);
  assert.ok(await read(quiet+" && !world.pool.has('5-4')"));
  await tap('Log');

  // The replay button must honor the block the pilot actually chose,
  // even as a new volley arrives behind the drawer.
  const earlier=await read('battle.latest');
  await read("trial.fire('planet')");
  await wait('battle.latest===p.readHeight');
  assert.equal(await read('!!active'),false);
  await tap('replay-harbor');
  await step(.65);
  assert.equal(await read('battle.current?.height'),earlier);
  await check('rush-replay');
  await read("trial.fire('miss',1,"+earlier+")");
  await turn();
  assert.ok(await read("battle.replaying && battle.latest===p.readHeight-1"),'Late receipts leave newer history intact');
  await read("trial.fire('miss',1,battle.latest)");
  await wait("!battle.replaying && active?.miss==='evade'");
  await step(.35);
  await read("trial.fire('planet'),scene.skip()");
  await turn();
  await step(.15);
  assert.ok(await read(quiet),'Resume takes precedence over pending renderer imports');
  assert.equal(await read('battle.latest'),await read('p.readHeight'));

  // A very long report should not block the next arrival for half a minute.
  await read("trial.fire('miss',12)");
  await wait('battle.current?.beats.length===12');
  await step(.45);
  await read("trial.fire('planet')");
  await wait('battle.queue.length===1');
  await step(4);
  assert.ok(await read("battle.current?.height===p.readHeight && active?.miss==='planet'"));
  await step(1.65);
  await check('rush-planet');
  await read("Object.defineProperty(document,'hidden',{value:true,configurable:true}),document.dispatchEvent(new Event('visibilitychange'))");
  await read("delete document.hidden,document.dispatchEvent(new Event('visibilitychange')),f.touch(),scene.paint()");
  await step(.25);
  assert.ok(await read(quiet+" && world.radar.visible && !world.pool.has('5-4')"));
  await check('rush-return');

  // Use a two-event transaction to prove the second row starts at its
  // own exchange. No combat history request or order should be needed.
  await read("trial.fire('multi')");
  await wait("battle.current?.beats.length===2");
  await read('scene.skip()');
  await tap('Log');
  const second=await read("scene.watch.receipts.find(r=>r.height===p.readHeight && r.id.endsWith(':1'))?.id");
  assert.ok(second);
  await tap(second);
  await step(.8);
  assert.ok(await read("battle.replaying && battle.current.beats.length===1 && active.from.id==='5-90'"));
  await check('rush-second');
  await step(1.65);
  assert.ok(await read(quiet+" && !world.pool.has('5-4') && p.structs.get('5-1').health===6"));
  await tap('play-battle');
  await wait('!!scene.field?.reader.exchange.arena');
  await step(.5);
  await tap('pin-5-90');
  await step(.2);
  assert.ok(await read("!!$('[data-k=commit-fire]')"));
  await read("trial.fire('miss',12)");
  await wait('battle.current?.beats.length===12');
  await step(.45);
  await read("trial.fire('miss',4)");
  await wait('battle.queue.length===1');
  await step(13);
  assert.ok(await read(quiet+` && !scene.field.reader.exchange.shot && world.board.view?.kind==='attack' &&
    !$('[data-k=commit-fire]')`),'The tactical overlay must not replay a finished exchange or restore a stale lock');
  await check('rush-board');
  console.log(w+' × '+h+' · '+(still?'reduced motion, ':'')+'busy wire, late receipts, loss, replay, skip and background passed');
}
