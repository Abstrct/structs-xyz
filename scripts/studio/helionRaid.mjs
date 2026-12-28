/* Play a raid on the built /live screen. The studio owns all positions,
 * receipts and captured orders. Clicks and targeting use production code. */
import {strict as assert} from 'node:assert';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';
import {installLife} from './lifeFixture.mjs';
import {installRaid} from './raidFixture.mjs';

const shots=process.env.STUDIO_HELION_RAID_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});

// Sample every displayed beat, including any duplicate between CDP polls.
// A valid receipt should light up the raid stage, never the harbor at home.
function observe() {
  const scene=window.__structs.screens().live, trial=window.raidTrial;
  const rows=trial.rows=[];
  // Hold just the next Fire check, without stalling normal orbit updates.
  // Incoming shots can interrupt this read even if the scan still shows
  // the original HP when it resumes.
  trial.delayScan=()=>{
    const read=window.fetch;
    window.fetch=async(request,init)=>{
      if (scene.pending && new URL(request.url || request,location.href).pathname==='/structs/planet/2-89') {
        window.fetch=read;
        await new Promise(resolve=>{trial.resumeScan=resolve;});
        delete trial.resumeScan;
      }
      return read(request,init);
    };
  };
  let previous;
  function frame() {
    const stage=scene.field?.stage, b=stage?.beat;
    if (scene.world.battle?.active) trial.leaked=true;
    if (b) {
      if (b.id!==previous) rows.push({id:b.id,kind:b.kind,from:b.from.id,to:b.to.id,guard:b.guard?.id,
        damage:b.damage,particles:0});
      const row=rows.at(-1);
      if (stage.time>=stage.impact) row.landed=true;
      stage.root.traverseVisible(mesh=>{
        if (!mesh.isInstancedMesh || !mesh.count) return;
        const m=mesh.instanceMatrix;
        if (mesh.count>m.count || !m.array.subarray(0,16*mesh.count).every(Number.isFinite)) row.invalid=true;
        row.particles=Math.max(row.particles,mesh.count);
      });
    }
    previous=b?.id;
    requestAnimationFrame(frame);
  }
  frame();
}

async function run(site,w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,reducedMotion:mobile,
    init:'('+offline+')();localStorage.setItem("structs.muted","1");',
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=code=>b.evaluate(`(()=>{
    const $=s=>document.querySelector(s),f=window.fixture,p=f?.p,x=window.__structs,scene=x?.screens().live,
      field=scene?.field,stage=field?.stage,trial=window.raidTrial, hud=$('.hf-hud')?.textContent || '';
    return (${code});
  })()`);
  const wait=async code=>{
    for (let i=0;i<240;i++) {
      assert.deepEqual(b.problems,[]);
      const value=await read(code);
      if (value) return value;
      await sleep(65);
    }
    throw Error('Waiting for '+code);
  };
  const click=async selector=>press(await wait(`(()=>{
      const el=$('${selector}');
      if (!el || el.disabled) return;
      el.scrollIntoView({block:'nearest',inline:'nearest'});
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return r.width && r.height && el.contains(document.elementFromPoint(x,y)) && {x,y};
    })()`));
  const press=async point=>{
    if (mobile) {
      await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else for (const type of ['mousePressed','mouseReleased'])
      await b.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
    await sleep(140);
  };
  // Pick through the same native gesture surface used by the player.
  const pick=async id=>press(await wait(`(()=>{
    const w=scene.world, id='${id}', zone=$('.hl-world');
    const center=w.pool.get(id)?.root.position.clone() || stage?.globe.position.clone();
    if (!center) return;
    center.project(w.camera);
    const px=(1+center.x)*innerWidth/2, py=(1-center.y)*innerHeight/2;
    for (const dx of [0,-16,16,-58,58,-110,110]) for (const dy of [0,12,-12,40,-40,85,-85]) {
      const x=px+dx,y=py+dy;
      if (document.elementFromPoint(x,y)===zone && w.pick(x,y)===id) return {x,y};
    }
  })()`));
  const tap=key=>click('[data-k="'+key+'"]');
  const capture=async name=>{
    if (shots) writeFileSync(shots+'/raid-'+name+'-'+w+'.jpg',await b.shot('jpeg',93));
  };
  let sent=0;
  const check=async ()=>{
    assert.equal(await read('location.pathname'),'/live');
    assert.equal(await read('f.orders.length'),sent,'unexpected order from selection, receipt or stale scan');
    assert.ok(await read('x.txq.paused && !trial.leaked'),'offline with no harbor playback');
    assert.deepEqual(b.problems,[]);
  };
  const frame=async name=>{
    await sleep(300);
    await capture(name);
    await check();
    const clipped=await read(`[...document.querySelectorAll('.voyage[data-field=raid] :is(.hr-strip,.hf-hud,.hl-pin,nav button,[data-k=commit-fire])')]
      .filter(el=>{const r=el.getBoundingClientRect();return r.width && (r.x< -1 || r.right>innerWidth+1 || r.top< -1 || r.bottom>innerHeight+1)})
      .map(el=>el.dataset.k || el.className)`);
    assert.deepEqual(clipped,[],w+' '+name+' clipped '+clipped.join(', '));
  };
  const direct=async key=>{
    await tap(key);
    assert.equal(await read("!!$('.confirm-back')"),false,key+' should act without another prompt');
  };
  const delayShot=async()=>{
    await read('trial.delayScan()');
    await direct('commit-fire');
    await wait('scene.pending && !!trial.resumeScan');
    await check();
  };
  const send=async (key,kind,verb,fields)=>{
    if (kind==='return') {
      await tap(key);
      await wait("!!$('.confirm-back button.danger')");
      assert.doesNotMatch(await read("$('.confirm-back').textContent"),/approval expires|\b(?:blocks?|proofs?|receipts?)\b/i);
      await check();
      await click('.confirm-back button.danger');
    } else await direct(key);
    await wait('f.orders.length>='+String(++sent)+' && !scene.pending');
    const job=await read('f.orders.at(-1)');
    assert.equal(job.review.kind,kind==='return'?'return':'operation');
    if (kind!=='return') assert.equal(job.review.order.kind,kind);
    assert.equal(job.account,0); assert.equal(job.playerId,'1-340');
    assert.equal(job.status,'waiting');
    assert.equal(job.msgs.length,1);
    assert.equal(job.msgs[0].typeUrl,'/structs.structs.Msg'+verb);
    for (const [key,value] of Object.entries(fields)) assert.deepEqual(job.msgs[0].value[key],value,key);
    await check();
  };
  const hp=()=>read("['5-1','5-4','5-88','5-89','5-2','5-94'].map(id=>(p.structs.get(id)||f.foes.get(id)).health)");
  const exchange=async (name,expected)=>{
    const before=await hp(),start=await read('trial.rows.length');
    await read(`trial.fire('${name}'),trial.resumeScan?.()`);
    await wait('!scene.pending');
    if (name==='counter') await read("trial.fire('repeat')");
    await wait(`trial.rows.length>=${start+expected.length} && trial.rows.at(-1).landed`);
    await capture(name);
    await wait("stage && !stage.beat && !!$('.hr-strip') && !/Counterfire|Intercept|Incoming fire/i.test(hud)");
    await wait("field.awaiting.size>0 && !!$('.hl-event')");
    const rows=await read('trial.rows.slice('+start+')');
    assert.equal(rows.length,expected.length,'each recorded beat plays once');
    for (const [i,row] of rows.entries()) {
      for (const [key,value] of Object.entries(expected[i])) assert.equal(row[key],value,name+' '+key);
      assert.ok(row.landed && row.particles>0 && !row.invalid,'finite impact effects on the raid stage');
    }
    assert.deepEqual(await hp(),before,'the receipt did not mutate the commander or LCD');
    await read('trial.settle()');
    await tap('raid-scan');
    await wait("!field.awaiting.size && !field.request");
    await check();
  };

  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); (${installLife})(); (${installRaid})();`);
    await wait("!!$('.voyage[data-mode=command] [data-k=play-raid]')");
    await b.evaluate(`(${observe})();`);
    await tap('play-raid');
    await tap('chart');
    await wait("!!$('.hl-drawer input')");
    await read("(()=>{const el=$('.hl-drawer input'); el.value='2-89'; el.dispatchEvent(new Event('input'))})()");
    await tap('scan-2-89');
    await send('review-launch','launch','FleetMove',{fleetId:'9-123',destinationLocationId:'2-89'});
    await read('trial.sail()');
    await sleep(320);
    assert.ok(await read("p.fleet.status==='onStation' && !$('.voyage[data-field=raid]')"),
      'the receipt alone cannot move the camera');
    await read('trial.arrive()');
    await wait("!!$('.voyage[data-field=raid]') && !!stage");
    if (!mobile) {
      await wait("stage.travelling && stage.travel>.5 && !!stage.departure");
      await capture('flight');
      await tap('fight');
    } else assert.equal(await read('stage.travelling'),false,'reduce motion skips flight');
    await wait("!!$('.hr-strip') && !!$('[data-k=pin-5-88]') && !!$('[data-k=pin-5-89]')");
    assert.match(await read("$('.hr-strip').textContent"),/Defending fleet.*Installations/);
    assert.equal(await read("$('[data-k=pin-5-89]').dataset.ambit"),'space');
    assert.match(await read('hud'),/Rill.+8 ore.+Shield 75.+Guns 1/);
    assert.match(await read('hud'),/flagship/i);
    await frame('orbit');

    await pick('5-4');
    await wait("field.source==='5-4'");
    await pick('5-89');
    await wait("!!$('[data-k=commit-fire]:enabled')");
    assert.match(await read('hud'),/Vela.*1 can intercept · 2 can counter/);
    await frame('lock');
    await send('commit-fire','fire','StructAttack',{operatingStructId:'5-4',targetStructId:['5-89'],weaponSystem:'primaryWeapon'});
    assert.equal(await read('trial.rows.length'),0,'no fire on enqueue');
    assert.deepEqual(await hp(),[6,3,3,6,3,6]);
    await exchange('counter',[
      {kind:'counter',from:'5-88',to:'5-4',damage:1},
      {kind:'shot',from:'5-4',to:'5-89',guard:'5-88',damage:2},
    ]);
    assert.deepEqual(await hp(),[6,2,1,6,3,6]);
    await wait("$('[data-k=pin-5-88]')?.title.includes('1 HP')");
    await pick('2-89');
    await wait("!!$('[data-k=pin-5-96]') && !!$('[data-k=pin-5-97]') && !!$('[data-k=pin-5-99]')");
    assert.equal(await read("$('[data-k=pin-5-96]').dataset.ambit"),'space','a planetary shield operates in Space');
    assert.equal(await read("$('[data-k=pin-5-99]').dataset.ambit"),'land');
    await tap('pin-5-2');
    await tap('pin-5-99');
    await frame('defenses');

    // The cannon takes damage between the tap and the final scan.
    // The changed battlefield must stop the shot before enqueue.
    await delayShot();
    await read("f.foes.get('5-99').health--,trial.resumeScan()");
    await wait("!scene.pending && $('[data-k=pin-5-99]')?.title.includes('5 HP')");
    await check();
    await tap('raid-surface');
    await wait("!!$('[data-k=pin-5-94]') && !!$('[data-k=pin-5-95]')");
    assert.equal(await read("$('[data-k=pin-5-95]').dataset.ambit"),'water');
    await tap('pin-5-94');
    await frame('industry');
    await send('commit-fire','fire','StructAttack',{operatingStructId:'5-2',targetStructId:['5-94'],weaponSystem:'primaryWeapon'});
    await exchange('planet',[
      {kind:'shot',from:'5-2',to:'5-94',damage:2},
      {kind:'cannon',from:'2-89',to:'5-2',damage:1},
    ]);
    assert.deepEqual(await hp(),[6,2,1,6,2,4]);
    await tap('raid-orbit');
    await wait("!!$('[data-k=pin-5-89]')");
    // Switch mounts, then interrupt Fire before the final scan returns.
    await tap('arm-secondaryWeapon');
    await tap('pin-5-89');
    await delayShot();
    await exchange('incoming',[{kind:'shot',from:'5-89',to:'5-1',damage:2}]);
    assert.deepEqual(await hp(),[4,2,1,6,2,4]);
    assert.equal(await read("!!$('.confirm-back') || !!$('[data-k=commit-fire]')"),false,'incoming fire clears the pending shot');

    await tap('tab-now');
    await wait("!$('.voyage[data-field=raid]')");
    await tap('tab-fleet');
    await wait("!!$('.voyage[data-field=raid] .hr-strip') && !!$('[data-k=pin-5-89]')");
    assert.equal(await read('stage.travelling'),false,'return to the deployed fleet without replaying launch');
    await frame('rejoin');
    if (mobile) {
      // Finish the fight from receipts. This time publish the snapshot
      // while the shot is still in flight and skip to the refreshed roster.
      for (const name of ['counter','hit','hit','hit']) {
        await read(`trial.fire('${name}'),trial.settle()`);
        await tap('raid-resume');
        await wait("!stage.beat && !field.awaiting.size && !field.request && !!$('.hr-strip')");
      }
      await wait("p.raid.status==='waiting' && /Hold orbit/i.test(hud)");
      assert.doesNotMatch(await read('hud'),/\b(?:proofs?|blocks?)\b/i);
      assert.ok(!await read("!!$('[data-k=pin-5-89]')"),'the fallen flagship left the roster');
      await frame('hold');
      await read('trial.win()');
      await wait("/Raid successful.*8 ore seized/i.test(hud)");
      await frame('breach');
    } else {
      await send('return','return','FleetMove',{fleetId:'9-123',destinationLocationId:'2-80'});
      await read('trial.recall()');
      await wait("/Fleet recalled/i.test(hud)");
    }
    assert.equal(await read('p.fleet.locationId'),'2-89','hold position until the return snapshot');
    await read('trial.home()');
    await wait("!$('.voyage[data-field=raid]') && !stage && !!$('[data-k=play-raid]')");
    assert.equal(await read('p.fleet.locationId'),'2-80');
    assert.equal(await read('p.ore'),mobile?10:2);
    await check();
    console.log(w+' × '+h+' · direct launch and fire, interception, surface combat, stale scan, interrupted fire, return to fleet and '+(mobile?'raid success':'recall')+' passed');
  } catch (error) {
    console.error(w,h,await read("document.body.innerText.slice(-900)"),b.problems);
    await capture('failed');
    throw error;
  } finally {await b.close();}
}

const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname),'Local preview only');
  await run(site,1360,820,false);
  await run(site,390,844,true);
} finally {await site.close();}
