/* An attack can land while Fire is checking a target. A late scan of
 * the undamaged hull must never revive the interrupted order. */
import {strict as assert} from 'node:assert';

export async function reviewTrial({read,wait,check,w,h,still,tap,b}) {
  assert.ok(await read("x.txq.paused && p.address==='fixture' && !f.orders.length"));
  await read("p.structs.get('5-4').health=1,f.foes.get('5-90').health=2,f.touch()");
  const paint=()=>b.evaluate('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
  const held=async (mode,button,attack,lost)=>{
    await wait(`!!$('[data-k=${button}]:enabled')`);
    assert.deepEqual(await read('scene.field?.targets ?? scene.station?.picks'),['5-90'],mode+' targets the visitor');
    // Hold only the final check of the locked visitor. Let subsequent
    // readings through normally while the original response is in flight.
    await read(`(()=>{
      const fetch=window.fetch;
      window.fetch=async(request,init)=>{
        const response=fetch(request,init);
        if (scene.pending && new URL(request.url || request,location.href).pathname==='/structs/struct/5-90') {
          window.fetch=fetch;
          await new Promise(resolve=>{trial.resumeScan=resolve;});
          delete trial.resumeScan;
        }
        return response;
      };
    })()`);
    await tap(button);
    await wait("scene.pending && (!!trial.resumeScan || !!$('.confirm-back'))");
    assert.equal(await read("!!$('.confirm-back')"),false,mode+' Fire needs no confirmation');
    await read("trial.fire('away'),trial.fire('failed')");
    await paint();
    assert.ok(await read("scene.pending && scene.firing && !!trial.resumeScan && !active && !$('.confirm-back')"),
      mode+' aim survives unrelated and failed transactions');
    await check('review-'+mode);

    // A fresh warning is required for each interruption, even if the first
    // toast has not timed out. Resume the stale read in the same frame.
    await read(`trial.prior=$('.toast'),trial.fire('${attack}'),trial.resumeScan()`);
    await wait("!scene.pending && !trial.resumeScan && !$('.confirm-back')");
    await wait(`(()=>{
      const el=$('.toast');
      if (!el || el===trial.prior || !/aim/i.test(el.textContent)) return false;
      const r=el.getBoundingClientRect();
      return r.width>0 && r.height>0 && r.left>=-1 && r.right<=innerWidth+1 && r.top>=-1 && r.bottom<=innerHeight+1;
    })()`);
    await paint();
    await check('review-'+mode+'-changed');
    await wait(`!active && battle?.fallen.has('${lost}') && !(scene.field?.reader || scene.station)?.exchange.shot`);
    assert.ok(await read(`!(p.structs.get('${lost}') || f.foes.get('${lost}')).destroyed`),
      mode+' cancellation precedes the roster refresh');
    assert.equal(await read(`!!$('[data-k=${button}]')`),false,mode+' clears the old target lock');
    await check('review-'+mode+'-return');
  };

  await tap('play-battle');
  await wait("world.board.view?.kind==='attack' && !!$('[data-k=pin-5-90]')");
  await tap('pin-5-90');
  await held('field','commit-fire','block','5-4');

  // Keep the LCD behind. The fallen guard is not an option on either
  // board, and its occupied slot cannot be used to start a new build.
  await tap('tab-fleet');
  await wait("world.board.view?.kind==='fleet'");
  await tap('layer-space');
  await paint();
  await check('review-berth');
  assert.ok(await read(`!$('[data-k=pin-5-4]') && !world.pool.has('5-4') &&
    world.board.view.pieces.some(x=>x.id==='9-123:space:0' && x.state==='blocked' && x.label==='Skylight' && x.value==='Lost')`),
    'No selectable wreck or premature build pad');
  await tap('pin-9-123:space:0');
  await wait("scene.dock.textContent.includes('wreck') && scene.field.phase==='browse'");
  await check('review-wreck');
  await tap('pin-5-1');
  await wait("scene.field?.phase==='unit' && scene.field.inspectedId==='5-1' && $('.hf-info p')?.textContent.includes('Unguarded')");
  await tap('order-more');
  await wait("scene.station?.mode==='defend'");
  await check('review-systems');
  assert.ok(await read(`!$('[data-k=unit] option[value="5-4"]') &&
    $('[data-k=unit]').value==='5-1' && !$('[data-k=review-off]').disabled`),
    'The living flagship retains its order controls without the lost guard');
  await tap('Bridge');
  await tap('tab-now');
  await tap('Reports');
  await wait("!!$('.hl-drawer [data-k=\"5-1\"]')");
  assert.ok(await read(`!$('.hl-drawer [data-k="5-4"]') && p.fleet.space[0]==='5-4' &&
    p.structs.get('5-1').defenders.includes('5-4') && !p.structs.get('5-4').destroyed`),
    'Reports hide the casualty without changing the underlying fleet');
  await tap('Close');

  await tap('tab-fleet');
  await wait("world.board.view?.kind==='fleet'");
  await read("trial.settle(),scene.paint()");
  await wait("world.board.view.pieces[0].value==='Lost'");
  await read('trial.releaseEscort()');
  await wait("world.board.view.pieces[0].state==='open'");
  await tap('pin-9-123:space:0');
  await tap('plan-4');
  await wait("!!$('[data-k=commit-build]')");
  await check('review-replacement');
  assert.ok(await read("!$('[data-k=commit-build]').disabled && !f.orders.length"),
    'Only a cleared position offers a replacement preview');
  await tap('Bridge menu');
  await tap('list-battle');
  await wait("!!$('[data-k=lock]') && $('[data-k=target]')?.value==='5-90'");
  await tap('lock');
  await held('list','review-fire','finish','5-90');
  assert.equal(await read(`!!$('[data-k=target] option[value="5-90"]')`),false,
    'The old target cannot be selected again from the stale scan');
  console.log(w+' × '+h+' · '+(still?'reduced motion, ':'')+'field and list Fire interruptions, loss, delayed berth release and replacement preview passed, no orders');
}
