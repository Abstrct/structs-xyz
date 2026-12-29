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
  // Hold just the final Launch or Fire check. A change of destination or
  // incoming shot can interrupt it while normal scout reads still resolve.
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
      if (b.guard) {
        const title=scene.dock.querySelector('.hf-info h2')?.textContent;
        const line=scene.dock.querySelector('.hf-info p')?.textContent || '';
        if (stage.time<stage.impact && title==='Salvo' && line.includes('→ Vela’s Spearpoint') && !line.includes('HP')) row.aim=true;
        if (stage.time>=stage.impact && title==='Intercept' &&
            /Vela’s Skylight took the hit for Spearpoint.*3\s*→\s*1\s*HP/.test(line)) row.covered=true;
      }
      if (stage.time>=stage.impact) {
        row.landed=true;
        row.sites=stage.coast?.visible?stage.coast.geometry.instanceCount:0;
        // Keep the last cannon on screen until the native press reaches it.
        // The next live ticks must end the exchange themselves.
        if (b.kind==='cannon' && trial.holdCannon) stage.time=Math.min(stage.time,stage.duration-.1);
      }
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
  const pointer=(point,down)=>mobile?
    b.send('Input.dispatchTouchEvent',{type:down?'touchStart':'touchEnd',touchPoints:down?[point]:[]}):
    b.send('Input.dispatchMouseEvent',{type:down?'mousePressed':'mouseReleased',...point,button:'left',clickCount:1});
  const press=async point=>{
    await pointer(point,true);
    await pointer(point,false);
    await sleep(140);
  };
  // Pick through the same native gesture surface used by the player.
  const pointOn=(id,impact=false)=>wait(`(()=>{
    const w=scene.world, id='${id}', zone=$('.hl-world');
    const center=w.pool.get(id)?.root.position.clone() || stage?.globe.position.clone();
    if (!center) return;
    center.project(w.camera);
    const px=(1+center.x)*innerWidth/2, py=(1-center.y)*innerHeight/2;
    for (const dx of [0,-16,16,-58,58,-110,110]) for (const dy of [0,12,-12,40,-40,85,-85]) {
      const x=px+dx,y=py+dy;
      if (document.elementFromPoint(x,y)!==zone) continue;
      if (${impact}) {
        // Still over the hull even though command picking is suspended.
        w.ray.setFromCamera({x:x/innerWidth*2-1,y:1-y/innerHeight*2},w.camera);
        if (w.ray.intersectObject(w.pool.get(id).body,false).length) return {x,y};
      } else if (w.pick(x,y)===id) return {x,y};
    }
  })()`);
  const pick=async id=>press(await pointOn(id));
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
    assert.doesNotMatch(await read('hud'),/\b(?:[012459]-\d+|slot\s*\d+)\b/i,name+' shows internal identifiers');
    const clipped=await read(`[...document.querySelectorAll('.voyage[data-field=raid] :is(.hr-strip,.hf-hud,.hl-pin,nav button,[data-k=commit-fire])')]
      .filter(el=>{const r=el.getBoundingClientRect();return r.width && (r.x< -1 || r.right>innerWidth+1 || r.top< -1 || r.bottom>innerHeight+1)})
      .map(el=>el.dataset.k || el.className)`);
    assert.deepEqual(clipped,[],w+' '+name+' clipped '+clipped.join(', '));
  };
  // Compare each drawn footprint to the actual model base. A planetary
  // shield lives in orbit even while it's listed under Installations.
  const terrain=()=>read(`(()=>{
    const coast=stage.coast;
    if (!coast?.visible) return [];
    return coast.material.uniforms.base.value.slice(0,coast.geometry.instanceCount).map(site=>{
      const hull=[...scene.world.pool].find(([,m])=>m.position.distanceToSquared(site)<1e-6);
      return [hull?.[0],site.w<0?'water':'land'];
    });
  })()`);
  const forecast=()=>read(`(()=>{
    const g=stage.shields.geometry,n=g.drawRange.count,{position,color}=g.attributes;
    const ready=[],shields=[];
    for (const {pad} of stage.berths) {
      const u=pad.icon.material.uniforms;
      if (pad.icon.visible && u.reach.value>0) ready.push(pad.piece.id);
      if (pad.icon.visible && u.cover.value) shields.push(pad.piece.id);
    }
    const shades=new Set();
    let replies=0;
    for (let i=0;i<n;i++) {
      if (color.getX(i)<.01 && color.getY(i)<.02) continue; // contrast edge
      shades.add(color.getX(i));
      if (color.getX(i)>color.getY(i)*3) replies++;
    }
    return {ready:ready.sort(),shields,shades:shades.size,replies,
      finite:n<=position.count && position.array.slice(0,n*3).every(Number.isFinite)};
  })()`);
  const direct=async key=>{
    await tap(key);
    assert.equal(await read("!!$('.confirm-back')"),false,key+' should act without another prompt');
  };
  const scout=async id=>{
    await tap('chart');
    await wait("!!$('.hl-drawer input')");
    await read(`(()=>{const el=$('.hl-drawer input'); el.value='${id}'; el.dispatchEvent(new Event('input'))})()`);
    await tap('scan-'+id);
    await wait(`!scene.panel && scene.station?.target?.planetId==='${id}'`);
  };
  const holdOrder=async key=>{
    await read('trial.delayScan()');
    await direct(key);
    await wait('scene.pending && !!trial.resumeScan');
    await check();
  };
  // Two input events can land before the next draw. Keep the previous
  // button in hand and release it only if it's still in the live HUD.
  const staleFire=async key=>{
    await wait(`!scene.pending && field.targets.length===1 && !!$('[data-k=commit-fire]:enabled') &&
      !!$('[data-k="${key}"]:enabled')`);
    const state=await read(`(()=>{
      const fire=$('[data-k=commit-fire]');
      $('[data-k="${key}"]').click();
      if (fire.isConnected) fire.click();
      return [field.targets.length,scene.pending];
    })()`);
    assert.deepEqual(state,[0,false],key+' must retire the previous Fire button before the next frame');
    await wait("!$('[data-k=commit-fire]')");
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
    if (name==='planet') await read('trial.holdCannon=true');
    await read(`trial.fire('${name}'),trial.resumeScan?.()`);
    await wait('!scene.pending');
    if (name==='counter') await read("trial.fire('repeat')");
    await wait(`trial.rows.length>=${start+expected.length} && trial.rows.at(-1).landed`);
    if (name==='incoming') assert.doesNotMatch(await read("$('.notice-urgent')?.textContent || ''"),/Under fire/i,
      'a witnessed shot cannot leave a second warning over the next choice');
    await capture(name);
    let held;
    if (name==='planet') {
      await wait("stage.beat?.kind==='cannon' && stage.time>=stage.duration-.1");
      held=await pointOn('5-2',true);
      assert.equal(await read(`!!scene.world.pick(${held.x},${held.y})`),false,'a volley suspends hull picking');
      await pointer(held,true);
      await wait("scene.world.holding && field.source==='5-2'");
      await read('trial.holdCannon=false');
    }
    await wait("stage && !stage.beat && !!$('.hr-strip') && !/Counterfire|Intercept|Incoming fire/i.test(hud)");
    if (held) {
      assert.ok(await read("scene.world.holding && field.entries.has('5-2')"),'the new controls appeared under the press');
      await pointer(held,false);
      await wait('!scene.world.holding');
      assert.deepEqual(await read('[field.source,field.targets,field.inspected]'),['5-2',[],''],
        'releasing a press begun during fire must preserve the selected ship and leave aim clear');
    }
    await wait("field.awaiting.size>0 && !!$('.hl-event')");
    assert.deepEqual((await forecast()).ready,[],'no range marks while the impact awaits a new scan');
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
    await scout('2-89');
    await holdOrder('review-launch');
    await scout('2-82');
    // Returning to Rill before that first check completes must not revive it.
    if (mobile) await scout('2-89');
    await read('trial.resumeScan()');
    await wait('!scene.pending && !trial.resumeScan');
    assert.equal(await read('scene.station?.target?.planetId'),mobile?'2-89':'2-82');
    assert.ok(await read("!scene.station.passage && p.fleet.status==='onStation'"),'no stale flight handoff');
    await check();
    if (!mobile) await scout('2-89');
    else {
      // A mobile connection can recover before either a draw or the final
      // scout reply. Reacquiring the same world must not dispatch the order.
      await holdOrder('review-launch');
      await read("(x.live.setState('down'),x.live.setState('live'),f.touch(),trial.resumeScan())");
      await wait("!scene.pending && !trial.resumeScan && scene.station?.target?.planetId==='2-89'");
      assert.ok(await read("!scene.station.passage && p.fleet.status==='onStation'"),'no launch across signal loss');
      await check();
    }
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
    assert.equal(await read('trial.inspections'),0,'a passive visit never waits for production');
    await tap('raid-surface');
    await tap('raid-surface'); // Installations 2/2, behind the defenses.
    await tap('pin-5-94');
    const pump="scene.world.pool.get('5-94')?.industry?.root.visible";
    await wait("trial.inspections===1 && hud.includes('Rig online')");
    await sleep(200);
    assert.equal(await read('!!'+pump),false,'an online rig without ore stays still');
    await tap('pin-5-94');
    await read('trial.working=trial.delayRig=true');
    await tap('pin-5-94');
    await wait('!!trial.finishRig');
    await tap('raid-orbit');
    await read('trial.delayRig=false,trial.finishRig(),true');
    await tap('raid-surface');
    await tap('raid-surface');
    await wait("!!$('[data-k=pin-5-94]')");
    assert.equal(await read('!!'+pump),false,'a late reading cannot animate a different inspection');
    await tap('pin-5-94');
    await wait(pump);
    assert.match(await read('hud'),/Mining · Orbit blocks credit/);
    await frame('working-rig');
    await tap('raid-orbit');
    await wait("!!$('[data-k=pin-5-89]')");
    assert.ok(await read("(()=>{const pin=$('[data-k=pin-5-89]');return pin.scrollWidth<=pin.clientWidth})()"),
      'the layer and flagship designation fit inside the target pin');
    assert.deepEqual(await terrain(),[]);

    await read("trial.flagPin=$('[data-k=pin-5-89]'),true");
    await pick('5-4');
    await wait("field.source==='5-4'");
    await wait("$('[data-k=pin-5-89]').dataset.state==='ready'");
    assert.ok(await read("trial.flagPin===$('[data-k=pin-5-89]')"),'aim reuses the same flagship label');
    await read("$('[data-k=pin-5-89]').focus()");
    await frame('preview');
    const flag=await forecast();
    assert.deepEqual(flag.ready,['5-88','5-89']);
    assert.deepEqual(flag.shields,['5-89']);
    assert.ok(flag.finite && flag.replies && flag.shades===3,'separate aim, guard and reply paths');
    assert.match(await read("$('[data-k=pin-5-89]').getAttribute('aria-label')"),/Skylight may intercept.*Spearpoint.*Skylight may counter/);
    await read("$('[data-k=pin-5-88]').focus()");
    await wait("stage.hover==='5-88'");
    await frame('compare-guard');
    const guard=await forecast();
    assert.ok(guard.replies>0 && guard.replies<flag.replies,'only the escort can answer this shot');
    assert.equal(await read("field.targets.length || !!$('[data-k=commit-fire]')"),false,'focus never locks or fires');
    // Raw ship flags don't change with the owner's supply. The flagship
    // still holds orbit even when neither it nor its guard can answer.
    const share=(value,n)=>read(`(()=>{
      const tx={height:p.readHeight,hash:'${'a'+n}'.repeat(32),time:Date.now(),
        events:[{type:'EventGrid',data:{gridRecord:{attributeId:'6-4-510',value:'${value}'}}}]};
      for (const receive of [...x.live.txL]) receive(tx);
      return field.targets.length;
    })()`);
    const engines=()=>read(`['5-89','5-88','5-4'].map(id=>{
      const m=scene.world.pool.get(id);
      return [m.fx.uShade.value,m.body.material.emissiveIntensity,m.jets.some(j=>j.visible)];
    })`);
    const lit=[.96,1.55,true],dark=[.32,.04,false];
    await read("trial.flagPin.focus()");
    await tap('pin-5-89');
    await wait("!!$('[data-k=commit-fire]:enabled')");
    assert.ok(await read("trial.flagPin===$('[data-k=pin-5-89]') && trial.flagPin.textContent.includes('6 HP') && trial.flagPin.title.includes('6 HP')"),
      'lock changes role to health without detaching the pin');
    if (!mobile) assert.ok(await read('document.activeElement===trial.flagPin'),'lock preserves keyboard focus');
    assert.ok(await read("!!$('[data-k=commit-fire] [aria-label=charge] svg')"),'the fire order names and shows the charge cost');
    assert.equal(await share('180000',1),1,'power still covers both ships, keep aim');
    await holdOrder('commit-fire');
    assert.equal(await share('174999',2),0,'a failed grid breaks aim during the final check');
    await read("trial.resumeScan()");
    await wait("!scene.pending && !field.request && field.failure.includes('Defenses changed')");
    assert.equal(await read("!!$('[data-k=commit-fire]')"),false,'a delayed first reading cannot re-arm stale defenses');
    await check();
    for (const [supply,label] of [['174999','No power to respond'],['?','Defense power unknown']]) {
      await read("f.guardSupply='"+supply+"'");
      if (supply==='?') await tap('raid-scan');
      await wait("!field.request && $('[data-k=pin-5-89]')?.title.includes('"+label+"')");
      assert.match(await read('hud'),/Select a target/,'an outage alone does not open a raid');
      if (supply!=='?') {
        assert.match(await read('hud'),/Enemy grid down/);
        await frame('blackout');
        assert.deepEqual(await engines(),[dark,dark,lit],'only ships on the failed grid lose propulsion');
      }
      assert.deepEqual((await forecast()).shields,[]);
      assert.equal((await forecast()).replies,0);
      await tap('pin-5-89');
      assert.ok(await read("hud.includes('"+label+"') && !!$('[data-k=commit-fire]')"));
      await tap('pin-5-89');
      if (supply!=='?') {
        await read("f.guardSupply='175000'");
        await share('175000',3);
        await wait("!field.request && !field.failure && $('[data-k=pin-5-89]')?.title.includes('Skylight may intercept')");
        assert.deepEqual(await engines(),[lit,lit,lit],'the reused ships recover their engines');
      }
    }
    await read("delete f.guardSupply");
    await tap('raid-scan');
    await wait("!field.request && $('[data-k=pin-5-89]')?.title.includes('Skylight may intercept')");
    assert.deepEqual((await forecast()).shields,['5-89']);
    // The ship stays in sight while stealthed. A cross-layer weapon
    // cannot lock it. Bringing it back to Space restores that choice.
    await read("Object.assign(f.foes.get('5-89'),{hidden:true,ambit:'air'})");
    await tap('raid-scan');
    await wait("!field.request && $('[data-k=pin-5-89]')?.dataset.ambit==='air'");
    assert.ok(await read("!trial.flagPin.isConnected"),'new layer replaces the label and its hit area');
    assert.match(await read("$('[data-k=pin-5-89]').innerText"),/stealth/i);
    assert.deepEqual((await forecast()).ready,['5-88']);
    await tap('pin-5-89');
    assert.match(await read('hud'),/Attack from Air/i);
    assert.equal(await read("field.targets.length || !!$('[data-k=commit-fire]')"),false);
    await frame('stealth');
    await read("f.foes.get('5-89').ambit='space'");
    await tap('raid-scan');
    await wait("!field.request && $('[data-k=pin-5-89]')?.dataset.state==='ready'");
    assert.deepEqual((await forecast()).ready,['5-88','5-89']);
    await read("f.foes.get('5-89').hidden=false");
    // A guard whose position no longer agrees with its fleet makes this
    // read unusable. Old hulls can stay, old firing solutions cannot.
    await read("f.foes.get('5-88').slot++");
    await tap('raid-scan');
    await wait("!!field.failure && !field.request && !$('[data-k=pin-5-89]').title.includes('In range')");
    await frame('lost-guard');
    assert.deepEqual(await forecast(),{ready:[],shields:[],shades:0,replies:0,finite:true});
    await read("f.foes.get('5-88').slot--");
    await tap('raid-scan');
    await wait("!field.failure && !field.request && $('[data-k=pin-5-89]').title.includes('Skylight may intercept')");
    await tap('pin-5-88');
    assert.match(await read('hud'),/If Skylight falls, Spearpoint loses cover/);
    await frame('expose');
    await tap('pin-5-88');
    await pick('5-89');
    await wait("!!$('[data-k=commit-fire]:enabled')");
    assert.match(await read('hud'),/Vela.*1 can intercept · 2 can counter/);
    await frame('lock');
    await staleFire('raid-surface');
    await tap('raid-orbit');
    await tap('pin-5-89');
    // A visitor arrives at home while Skylight has a lock over Rill.
    // Reading the signal must be reversible and never authorize a shot.
    await read("p.planet.Planet.name='Sundown',p.planet.planetAttributes.blockStartRaid=String(p.readHeight),f.away(true)");
    await wait("!!$('[data-k=home-alarm]')");
    assert.match(await read("$('[data-k=home-alarm]').textContent"),/Lasersword.*2\/3/);
    await frame('alarm');
    await staleFire('home-alarm');
    await wait("!!$('[data-k=raid-home]') && !$('[data-k=commit-fire]') && hud.includes('Earliest breach in')");
    assert.match(await read('hud'),/Rill.*Lyra’s fleet over Sundown.*reset.*2 ore at home.*gives up/);
    assert.match(await read("$('[data-k=pin-5-89]').textContent"),/Vela/);
    assert.doesNotMatch(await read("[...document.querySelectorAll('.hl-pin')].map(p=>p.textContent).join()"),/Lyra/);
    await frame('compare');
    await tap('raid-stay');
    await wait("!!$('.hr-strip') && !field.source && !field.targets.length");
    assert.match(await read("$('[data-k=pin-5-89]').textContent"),/Spearpoint/);
    await read(`(()=>{
      trial.parked=stage;trial.freed=0;
      stage.shields.geometry.addEventListener('dispose',()=>trial.freed++);
    })()`);
    await tap('home-alarm');
    await tap('raid-home');
    await wait("field?.inspectedId==='5-14' && !stage && hud.includes('Lasersword')");
    assert.ok(await read(`!trial.freed && !trial.parked.beat && !trial.parked.berths.length &&
      !trial.parked.root.parent && !trial.parked.departure && !trial.parked.globe`),'park effects without keeping pads');
    assert.match(await read("$('[data-k=rejoin-raid]').textContent"),/Rejoin raid · Rill/);
    assert.match(await read('hud'),/Orbit blocked/);
    assert.ok(await read("!!$('[data-k=rig-recall]:enabled') && !$('[data-k=commit-off].prime')"));
    await frame('rig');
    await tap('rig-recall');
    await wait("!!$('.confirm-back button.danger')");
    await click('.confirm-back .btn.ghost');
    await wait("!scene.pending && !$('.confirm-back') && !!$('[data-k=rejoin-raid]')");
    await check();
    // A bad remote roster must not strand the pilot above that planet.
    // Home is still a complete reading with its own living crew.
    await read("f.foes.get('5-88').slot++");
    await tap('rejoin-raid');
    await wait("!!field.failure && !field.request && !field.arena && !!$('[data-k=home-alarm]')");
    assert.ok(await read('stage===trial.parked && !trial.freed && !field.entries.size'),'no previous targets in the warm scene');
    await tap('home-alarm');
    await wait("!!$('[data-k=raid-home]') && hud.includes('Checking defenses')");
    assert.doesNotMatch(await read("$('.hf-info small').textContent"),/8 ore|Earliest breach/);
    assert.match(await read("$('.hf-info p').textContent"),/2 ore at home\. Earliest breach/,
      'losing sight of Rill does not erase the independent warning at Sundown');
    await tap('raid-home');
    await wait("field?.inspectedId==='5-14' && !stage");
    await read("f.foes.get('5-88').slot--");
    await check();
    // A prepared shield mesh can outlive the scan that identified it.
    // Damage during the visit home must show up on the very first pick.
    await read("f.foes.get('5-96').health=4");
    await tap('rejoin-raid');
    await wait("!!$('.hr-strip') && !!$('[data-k=home-alarm]')");
    assert.ok(await read("!field.source && !field.targets.length && !$('[data-k=commit-fire]')"));
    await tap('raid-surface');
    await wait("!!$('[data-k=pin-5-96]')");
    assert.match(await read("$('[data-k=pin-5-96]').title"),/4 HP/);
    await tap('raid-orbit');
    await wait("!!$('[data-k=pin-5-89]')");
    await read("p.planet.planetAttributes.blockStartRaid='0',f.away()");
    await wait("!$('[data-k=home-alarm]')");
    await check();
    await pick('5-4');
    await wait("field.source==='5-4'");
    await pick('5-89');
    await wait("!!$('[data-k=commit-fire]:enabled')");
    await send('commit-fire','fire','StructAttack',{operatingStructId:'5-4',targetStructId:['5-89'],weaponSystem:'primaryWeapon'});
    assert.equal(await read('trial.rows.length'),0,'no fire on enqueue');
    assert.deepEqual(await hp(),[6,3,3,6,3,6]);
    await exchange('counter',[
      {kind:'counter',from:'5-88',to:'5-4',damage:1},
      {kind:'shot',from:'5-4',to:'5-89',guard:'5-88',damage:2,aim:true,covered:true},
    ]);
    assert.deepEqual(await hp(),[6,2,1,6,3,6]);
    await wait("$('[data-k=pin-5-88]')?.title.includes('1 HP')");
    await pick('2-89');
    await wait("!!$('[data-k=pin-5-96]') && !!$('[data-k=pin-5-97]') && !!$('[data-k=pin-5-99]')");
    assert.equal(await read("$('[data-k=pin-5-96]').dataset.ambit"),'space','a planetary shield operates in Space');
    assert.equal(await read("$('[data-k=pin-5-99]').dataset.ambit"),'land');
    await tap('pin-5-2');
    await frame('accelerator');
    assert.deepEqual((await forecast()).ready,['5-99']);
    assert.ok((await forecast()).replies>0,'warn of planetary return fire');
    assert.match(await read("$('[data-k=pin-5-99]').title"),/Cannon fire possible/);
    await read("f.guardSupply='0'");
    await share('0',4);
    await wait("!field.request && !field.failure && field.arena?.power.get('1-510')===false && $('[data-k=pin-5-99]')?.dataset.state==='ready'");
    assert.doesNotMatch(await read("$('[data-k=pin-5-99]').title"),/Cannon fire possible/);
    assert.match(await read('hud'),/Guns 1/,'the cannon is still installed');
    assert.equal((await forecast()).replies,0,'offline cannons do not fire');
    await read("f.guardSupply='?'");
    await tap('raid-scan');
    await wait("!field.request && $('[data-k=pin-5-99]')?.title.includes('Defense power unknown')");
    assert.equal((await forecast()).replies,0,'a missing power reading cannot draw a cannon arrow');
    await tap('pin-5-99');
    assert.match(await read('hud'),/Defense power unknown/);
    assert.doesNotMatch(await read('hud'),/No counterfire|Cannon fire possible/);
    await tap('pin-5-99');
    await read("delete f.guardSupply");
    await tap('raid-scan');
    await wait("!field.request && $('[data-k=pin-5-99]')?.title.includes('Cannon fire possible')");
    await tap('pin-5-99');
    await staleFire('arm-secondaryWeapon');
    await frame('plasma');
    assert.deepEqual((await forecast()).ready,['5-96','5-97']);
    assert.ok((await forecast()).replies>0,'the cannon still covers the planet’s orbital installations');
    assert.equal(await read("!!$('[data-k=commit-fire]')"),false);
    await tap('arm-primaryWeapon');
    await tap('pin-5-99');
    assert.match(await read("$('[data-k=pin-5-99]').title"),/Lookout/);
    await frame('defenses');
    assert.deepEqual(await terrain(),[['5-99','land']]);

    // The cannon takes damage between the tap and the final scan.
    // The changed battlefield must stop the shot before enqueue.
    await holdOrder('commit-fire');
    await read("f.foes.get('5-99').health--,trial.resumeScan()");
    await wait("!scene.pending && $('[data-k=pin-5-99]')?.title.includes('5 HP')");
    assert.match(await read("$('[data-k=notice]')?.textContent || ''"),/Battle changed/);
    await check();
    await tap('raid-surface');
    await wait("!!$('[data-k=pin-5-94]') && !!$('[data-k=pin-5-95]')");
    assert.equal(await read("$('[data-k=pin-5-95]').dataset.ambit"),'water');
    await tap('pin-5-94');
    assert.match(await read("$('[data-k=pin-5-94]').title"),/Lasersword/);
    assert.match(await read("$('[data-k=pin-5-95]').title"),/Greybox/);
    assert.doesNotMatch(await read('document.body.innerText'),/Battle changed/);
    await frame('industry');
    assert.deepEqual(await terrain(),[['5-94','land'],['5-95','water']]);
    await send('commit-fire','fire','StructAttack',{operatingStructId:'5-2',targetStructId:['5-94'],weaponSystem:'primaryWeapon'});
    await exchange('planet',[
      {kind:'shot',from:'5-2',to:'5-94',damage:2,sites:2},
      {kind:'cannon',from:'2-89',to:'5-2',damage:1,sites:2},
    ]);
    assert.deepEqual(await hp(),[6,2,1,6,2,4]);
    await tap('raid-orbit');
    await wait("!!$('[data-k=pin-5-89]')");
    assert.deepEqual(await terrain(),[]);
    // Switch mounts, then interrupt Fire before the final scan returns.
    await tap('arm-secondaryWeapon');
    await tap('pin-5-89');
    await holdOrder('commit-fire');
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
      // See an interception from the pier. Hold the old roster for two
      // returns, including a repeat of the same packet. The guard cannot
      // return to the defense or provide a fresh target.
      await read('f.away(true)');
      await tap('home-alarm');
      await tap('raid-home');
      await wait("field?.inspectedId==='5-14' && !!$('[data-k=rejoin-raid]')");
      await read("trial.fire('counter')");
      await wait("$('[data-k=rejoin-raid]')?.textContent.includes('1 HP')");
      assert.doesNotMatch(await read("$('.hl-dock').innerText"),/Fire from/);
      assert.equal(await read("p.structs.get('5-4').health"),2,'commander still trails the exchange');
      await frame('away-hit');
      // The fleet service misses one refresh. The owner still has the
      // same home and fleet, and the hit is still true on recovery.
      await read("trial.missing=p.fleet,p.fleet=null,f.touch()");
      await wait("!$('[data-k=rejoin-raid]') && !$('[data-k=rig-recall]')");
      await read("p.fleet=trial.missing,f.touch()");
      await wait("$('[data-k=rejoin-raid]')?.textContent.includes('1 HP')");
      for (let i=0;i<2;i++) {
        if (i) {
          await tap('tab-home');
          await wait("!!$('[data-k=rejoin-raid]')");
          await read("trial.fire('repeat')");
        }
        await tap('rejoin-raid');
        await wait("!!$('.hr-strip') && !field.request && field.awaiting.size===2 && !stage.beat");
        assert.ok(await read("!field.source && !field.targets.length && !$('[data-k=pin-5-88]')"));
        assert.match(await read("$('[data-k=pin-5-4]').title"),/Skylight · 1\/3 · Space/);
        await tap('pin-5-4');
        await tap('pin-5-89');
        assert.ok(await read("!$('[data-k=commit-fire]:enabled') && !stage.beat"));
        await check();
      }
      await read('trial.settle(),f.away()');
      await tap('raid-scan');
      await wait("!stage.beat && !field.awaiting.size && !field.request && !!$('.hr-strip')");
      // Release the ship selected during the stale scan to read the
      // fleet's next objective after the flagship falls.
      await tap('pin-5-4');
      await wait("!field.source && !field.targets.length");
      // Finish the fight from receipts. This time publish the snapshot
      // while the shot is still in flight and skip to the refreshed roster.
      for (const name of ['hit','hit','hit']) {
        await read(`trial.fire('${name}'),trial.settle()`);
        await tap('raid-resume');
        await wait("!stage.beat && !field.awaiting.size && !field.request && !!$('.hr-strip')");
      }
      await wait("p.raid.status==='waiting' && /Hold orbit/i.test(hud)");
      assert.doesNotMatch(await read('hud'),/\b(?:proofs?|blocks?)\b/i);
      assert.ok(!await read("!!$('[data-k=pin-5-89]')"),'the fallen flagship left the roster');
      await frame('hold');
      await read('p.online=false,f.touch()');
      await wait("hud.includes('Restore power')");
      await read('p.gridPending=true,f.touch()');
      await wait("hud.includes('Checking station power')");
      await read("p.gridPending=false,p.online=true,trial.shield=p.raid.displayedShield,p.raid.displayedShield='0',f.touch()");
      await wait("hud.includes('Checking the breach')");
      assert.doesNotMatch(await read('hud'),/Earliest breach|Holding position/);
      await read('p.raid.displayedShield=trial.shield,f.touch()');
      await wait("/Earliest breach|Holding position/.test(hud)");
      await read('f.away(true)');
      await tap('home-alarm');
      await wait("!!$('[data-k=raid-stay]')");
      assert.match(await read("hud"),/Earliest breach|Holding position/);
      await frame('dilemma');
      await read('f.away()');
      await wait("!$('[data-k=home-alarm]') && !!$('.hr-strip')");
      await read('trial.win()');
      await wait("/Raid successful.*8 ore seized/i.test(hud)");
      await frame('breach');
    } else {
      await read('f.away(true)');
      await tap('home-alarm');
      await tap('return');
      await wait("!!$('.confirm-back button.danger')");
      await read('f.away()');
      await click('.confirm-back button.danger');
      await wait("!scene.pending && !$('.confirm-back') && !$('[data-k=home-alarm]')");
      await check();
      await send('return','return','FleetMove',{fleetId:'9-123',destinationLocationId:'2-80'});
      await read('trial.recall()');
      await wait("/Fleet recalled/i.test(hud)");
      assert.match(await read('hud'),/Fleet recalled from Rill/);
    }
    assert.equal(await read('p.fleet.locationId'),'2-89','hold position until the return snapshot');
    if (!mobile) {
      // Another helm launches to the same planet between two snapshots.
      // The completed raid cannot pin the new formation to its result.
      await read("trial.home(),trial.arrive(),f.away(true)");
      await wait("!!$('.hr-strip') && !field.result && !field.source && !field.targets.length");
      await tap('home-alarm');
      await tap('raid-home');
      await send('rig-recall','return','FleetMove',{fleetId:'9-123',destinationLocationId:'2-80'});
      await read("trial.recall()");
      await wait("!$('[data-k=rejoin-raid]') && !$('[data-k=rig-recall]')");
      await read("trial.home(),window.sceneLife.arrive()");
      await wait("field?.inspectedId==='5-14' && !!$('[data-k=rig-defend]')");
      assert.match(await read("$('[data-k=rig-defend]').innerText"),/Lyra in orbit/i);
      await frame('defend-rig');
      await tap('rig-defend');
      await wait("!!$('[data-k=pin-5-90]') && !$('[data-k=commit-fire]')");
      await read('window.sceneLife.clear()');
      await tap('field-rig');
      await wait("field?.inspectedId==='5-14' && !$('[data-k=rig-defend]')");
      await check();
      await tap('tab-now');
    }
    else await read('trial.home()');
    await wait("!$('.voyage[data-field=raid]') && !stage && !!$('[data-k=play-raid]')");
    assert.ok(await read('trial.freed===1 && !scene.standby'),'release parked effects once when the fleet returns');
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
