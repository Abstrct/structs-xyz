/** Two pilots with separate browser profiles, keys, worlds and guilds.
 * Both fly using /live. Seed is used only by the other guild's founder.
 * A shot counts when the defender, the raider and the private node agree. */
import assert from 'node:assert/strict';
import { mkdirSync,writeFileSync } from 'node:fs';
import { openBrowser } from '../studio/cdp.mjs';
import { privateWorld,joinPilot } from './privateWorld.mjs';
import { found } from './privateGuild.mjs';

const relief=process.argv.includes('--relief');
const night=process.argv.includes('--night');
const manual=process.argv.includes('--manual-fronts');
const fronts=manual || process.argv.includes('--fronts');
const liveIntervention=process.argv.includes('--live-intervention');
const intervention=liveIntervention || process.argv.includes('--intervention');
const returnShift=process.argv.includes('--return-shift');
const withdrawal=returnShift || process.argv.includes('--withdrawal');
const cancelFinish=process.argv.includes('--cancel-finish');
const deferred=cancelFinish || process.argv.includes('--deferred');
const blockade=deferred || process.argv.includes('--blockade');
if ([intervention,fronts,night,relief,withdrawal,blockade,process.argv.includes('--last-stand')].filter(Boolean).length>1)
  throw Error('Run each duel separately.');
const cargo=fronts || night || process.argv.includes('--cargo');
const shots=process.env.STUDIO_DUEL_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
const k=id=>'[data-k="'+id+'"]';
async function sample(pilot,browser,label) {
  assert.equal(await pilot.read('location.pathname'),'/live');
  // A centered caption can stick out on both sides of a 44 px button.
  // Check the actual glyphs as well as the box receiving taps.
  assert.deepEqual(await pilot.read(`[...document.querySelectorAll('.hf-key[data-k^=field-]:not(.hf-icon)')].filter(b=>{
    const r=b.getBoundingClientRect(),text=document.createRange();
    text.selectNodeContents(b.lastElementChild);
    const t=text.getBoundingClientRect();
    return r.width && (t.left<r.left-1 || t.right>r.right+1 || r.left<0 || r.right>innerWidth);
  }).map(b=>b.dataset.k)`),[],label);
  assert.doesNotMatch(await pilot.read("$('.voyage').innerText"),/\b\d+-\d+\b|\bslot \d+|\b(?:undefined|null)\b/i);
  if (shots) writeFileSync(shots+'/'+label+'.jpg',await browser.shot('jpeg',91));
}

// The raid identifies two pilots. Each can check the other's home in the
// same scene. Nova lost the flagship and Sundown's hold is empty.
async function scoutCargo(pilot,browser,key,world,ore,label) {
  const before=await pilot.read('a.txq.jobs.map(j=>j.id)');
  await pilot.press(key);
  await pilot.until("!!$('[data-k=scout-contact]')",6000);
  assert.match(await pilot.read("$('.vy-contact').textContent"),/Vela took 1 ore from Nova/);
  await pilot.press('scout-contact');
  await pilot.until(`$('[data-k=contact-report]')?.textContent.includes('${world}')`,10000);
  assert.ok(await pilot.read(`$('[data-k=contact-report]').textContent.includes('${ore} ore stored')`));
  assert.equal(await pilot.read("!!$('[data-k=plan-response],.confirm-back')"),false);
  assert.deepEqual(await pilot.read('a.txq.jobs.map(j=>j.id)'),before);
  await sample(pilot,browser,label);
  await pilot.press(key.startsWith('record-')?'Back':'Close');
}

async function name(p,name) {
  await p.until("!!$('.voyage[data-mode=command] [data-k=play-build]') && !a.txq.active.length");
  await p.press('Bridge menu');
  await p.press('edit-world');
  await p.until("!!$('[aria-label=\"World name\"]')");
  await p.read(`(()=>{const e=$('[aria-label="World name"]');e.value='${name}';e.dispatchEvent(new Event('input'))})()`);
  await p.press('publish-name');
  await p.committed('MsgPlanetUpdateName');
  await p.until(`p.planet.Planet.name==='${name}' && !$('.hl-curtain')`);
}

async function join(p,second,officer) {
  await officer('guild-membership-invite',p.pilot);
  await p.press('Bridge menu');
  await p.click('.vy-more summary');
  await p.press('Guild invitations');
  await p.press('guild-accept-'+second.id);
  await p.press('guild-confirm');
  await p.committed('MsgGuildMembershipInviteApprove');
  await p.until(`p.guildId==='${second.id}' && !$('.hl-curtain') && p.substationId==='${second.entrySubstationId}'`);
}

async function deploy(p,world,pilot,destination='Sundown') {
  await p.press('play-raid');
  await p.press('chart');
  await p.until("!!$('.hl-drawer input')");
  await p.read(`(()=>{const e=$('.hl-drawer input');e.value=${JSON.stringify(pilot)};e.dispatchEvent(new Event('input'))})()`);
  await p.press('scan-'+world);
  await p.until("!!$('[data-k=review-launch]:enabled')");
  assert.ok((await p.read("$('.voyage').innerText")).toUpperCase().includes(destination.toUpperCase()));
  await p.press('review-launch');
  await p.committed('MsgFleetMove');
  await p.until(`p.fleet.locationId==='${world}' && !!$('.voyage[data-field=raid] .hr-strip')`);
}

// Observe the renderer without synthesizing a receipt, modifying the fleet
// or pausing the game clock. Remember frames even if a receipt was fast.
async function observe(p) {
  await p.read(`(()=>{window.duel=[];
    window.openings=[];
    const v=a.screens().live;
    const capture=()=>{
      if (v.danger && window.openings.at(-1)?.text!==v.danger && v.dock.textContent.includes(v.danger))
        window.openings.push({text:v.danger,opens:v.breach.watch?.opens});
      const b=v.world.battle?.active || v.field?.stage?.beat;
      if (b && window.duel.at(-1)?.id!==b.id) window.duel.push({id:b.id,from:b.from.id,to:b.to.id,damage:b.damage,destroyed:!!b.to.destroyed});
      requestAnimationFrame(capture);
    };capture()})()`);
}

async function extractor(p,planet) {
  if (manual) await p.read('a.pow.save({autoSubmit:false})');
  await p.press('play-build');
  await p.press(await p.until(`$('[data-k^="pin-${planet}:"][data-state="open"]')?.dataset.k`));
  await p.press('plan-14');
  await p.press('commit-build');
  await p.committed('MsgStructBuildInitiate');
  if (manual) {
    const rig=await p.until('[...p.structs.values()].find(s=>s.typeId===14 && !s.built)?.id');
    await p.press('pin-'+rig);
    const build=await p.until("$('[data-k^=finish-build]:enabled')?.dataset.k",180000);
    assert.equal(await p.read("a.txq.jobs.some(j=>j.source==='pow')"),false);
    await p.press(build);
    await p.committed('MsgStructBuildComplete');
    await p.read("a.pow.save({autoSubmit:true})");
    await p.press('field-back');
  }
  return p.until('[...p.structs.values()].find(s=>s.typeId===14 && s.built)?.id',180000);
}

// Put real ore at stake. Build the extractor and run all three shifts before
// the ships meet. No credits or dummy results supplied by the test.
async function storeOre(p,world,planet) {
  const id=await extractor(p,planet);
  const step='p.steps.get('+JSON.stringify(id)+')';
  await p.press('pin-'+id);
  for (let n=1;n<=3;n++) {
    await p.until(`${step}?.nextStep===${n} && !!$('[data-k=order-step]:enabled') && p.day.deadline*1000-a.live.now()>7500`,90000);
    await p.press('order-step');
    await p.until(n===3?'p.ore===1':`${step}?.solvedToday || ${step}?.nextStep>${n}`,90000);
    console.log('Sundown · mining shift '+n+' of 3 complete');
  }
  assert.equal(Number((await world.query('player/'+p.pilot)).gridAttributes.ore),1);
  await sample(p,world.browser,'sundown-cargo');
  await p.press('tab-now');
}

async function recall(pilot) {
  await pilot.until("!!$('[data-k=return]:enabled') || !!$('[data-k=field-back]:enabled')");
  if (!await pilot.read("!!$('[data-k=return]:enabled')")) await pilot.press('field-back');
  await pilot.press('return');
  await pilot.click('.confirm-back .btn:not(.ghost)');
  await pilot.committed('MsgFleetMove');
}

// Cancelling a solved step withdraws permission to finish it. Let the
// ordinary twelve-block retry delay pass on both sides of a withdrawal.
async function cancelledShift(home,away,{browser,query},rig,queued,id) {
  const read=async()=>(await query('production/struct/'+rig)).production;
  const held=await read();
  assert.ok(held.underRaid && held.job?.challenge && held.job.step===1);
  const unsent=async underRaid=>{
    assert.deepEqual(await home.read(`${queued}.map(j=>[j.id,j.status,j.attempts,!!j.hash])`),[[id,'cancelled',0,false]]);
    const step=await read();
    assert.equal(step.underRaid,underRaid);
    assert.equal(step.solvedToday,false);
    assert.equal(step.progress,0);
    assert.equal(step.attempt,held.attempt);
    assert.equal(step.job?.challenge,held.job.challenge);
    assert.equal(await home.read('p.ore'),0);
  };
  await home.press('cancel-'+id);
  await home.until(`a.txq.paused && ${queued}[0]?.status==='cancelled'`);
  await unsent(true);
  await home.press('resume');
  await home.click('.confirm-back .btn:not(.ghost)');
  const siege=await home.until('!a.txq.paused && a.pow.settings.autoSubmit && a.live.height');
  await home.until('a.live.height>='+String(siege+13));
  await unsent(true);
  await sample(home,browser,'sundown-cancelled');
  await recall(away);
  const step=`p.steps.get('${rig}')`;
  const clear=`!p.planet.Planet.locationListStart && p.online && !p.workPending &&
    !p.retainedSteps?.has('${rig}') && ${step}?.online && !${step}.submissionBlocker &&
    !${step}.underRaid && !a.txq.paused && a.txq.signerHere && a.pow.settings.autoSubmit`;
  const open=await home.until(`${clear} && a.live.height`);
  await home.until(`${clear} && a.live.height>=${open+13}`);
  await unsent(false);
  const finish=await home.until("$('.ho-orders [data-k^=submit-]:enabled')?.dataset.k");
  assert.equal(await home.read(`$('${k(finish)}').textContent`),'Finish');
  await sample(home,browser,'sundown-finish');
  // Leave Orders for the actual machine. A tap on the hull is inspection
  // only. The button on that rig finishes this attempt in place.
  await home.press('Close');
  await home.press('play-build');
  await home.press('pin-'+rig);
  const here=finish.replace('submit-','finish-');
  await home.until(`$('${k(here)}')?.textContent.includes('Finish shift')`);
  await home.until(`a.screens().live.world.pool.get('${rig}')?.mode==='ready'`);
  assert.match(await home.read("$('.hf-info').textContent"),/Step 1\/3 · .+ left/);
  await unsent(false);
  await sample(home,browser,'sundown-ready');
  await home.press(here);
  const height=await home.committed('MsgStructOreMinerComplete');
  await home.until(`${step}?.solvedToday && !a.txq.active.length`);
  const orders=await home.read(`${queued}.map(j=>({
    id:j.id,status:j.status,attempts:j.attempts,signed:!!j.hash,work:j.work,rig:j.msgs[0].value.structId
  }))`);
  const original=orders.find(j=>j.id===id), paid=orders.find(j=>j.id!==id);
  assert.equal(orders.length,2);
  assert.ok(original?.work?.challenge && paid);
  assert.equal(original.work.manual,undefined,'the queued completion was automatic');
  assert.deepEqual(original,{id,status:'cancelled',attempts:0,signed:false,work:original.work,rig});
  // Only a deliberate Finish after this specific cancellation can
  // release the same attempt. An earlier choice must never release it.
  assert.deepEqual(paid,{id:paid.id,status:'success',attempts:1,signed:true,work:{...original.work,manual:id},rig});
  const credit=await read();
  assert.equal(credit.playerId,home.pilot);
  assert.equal(credit.attempt,held.attempt);
  assert.equal(credit.progress,1);
  assert.equal(credit.solvedToday,true);
  assert.equal(await home.read("a.txq.jobs.filter(j=>j.review?.kind==='mine').length"),1);
  await home.until(`a.screens().live.world.pool.get('${rig}')?.mode==='credited' &&
    $('.hf-info')?.textContent.includes('1/3 done') && !$('[data-k^=finish-]')`);
  await sample(home,browser,'sundown-counted');
  console.log('Cancelled completion · no retry through the siege or 13 clear blocks. Finish credited the same shift once at block '+height+'.');
}

await privateWorld(async world=>{
  const {browser,base,query,receipt}=world;
  const {first,second,officer}=await found(world);
  const other=await openBrowser({w:1360,h:820,mobile:false},{siteBase:base,
    flags:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const health=async id=>Number((await query('struct/'+id)).structAttributes.health);
  const fireAt=(home,away)=>async(p,from,to,last=false)=>{
    const before=await health(to);
    const shot=`window.duel.filter(b=>b.from==='${from}' && b.to==='${to}')`;
    // On the pier the raider gets a damage signal instead of an animation.
    // A countershot can therefore leave the two frame histories different.
    const watching=fronts && p===home?[home]:[home,away];
    const counts=await Promise.all(watching.map(q=>q.read(shot+'.length')));
    await p.press('pin-'+to);
    await p.until("!!$('[data-k=commit-fire]:enabled')",15000);
    await p.press('commit-fire');
    await p.committed('MsgStructAttack');
    const breach=last && await query('work/raid/'+await away.read('p.fleetId'));
    // Once a wreck is removed the old struct query is unavailable.
    // For the final shot require both destruction receipts and a cleared berth.
    const after=last?0:await health(to);
    assert.ok(after<before,'Node reports damage');
    await Promise.all(watching.map((q,i)=>q.until(shot+'.length>'+counts[i],12000)));
    const [a,b]=await Promise.all(watching.map(q=>q.read(shot+'.at(-1)')));
    assert.equal(a.damage,before-after);
    assert.equal(a.destroyed,last);
    if (watching.length===2) assert.deepEqual(a,b);
    else await away.until(`$('[data-k=rejoin-raid]')?.textContent.includes('Spearpoint · ${after} HP') &&
      p.structs.get('${to}')?.health===${after} && a.screens().live.watch.receipts.some(r=>r.id==='shot:${a.id.split(':').slice(0,2).join(':')}')`,20000);
    console.log((p===home?'Home':'Away')+' salvo seen by both players · '+before+' → '+after+' HP');
    if (fronts && last) {
      await away.press('tab-home');
      await away.until("!!$('[data-k=rejoin-raid]') && p.fleet.status==='away' && p.ore===0",5000);
    }
    await Promise.all([home.until('!a.screens().live.world.battle?.active'),away.until('!a.screens().live.field?.stage?.beat')]);
    return breach;
  };
  try {
    await other.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    const home=world.resident || await joinPilot(world,'Nova'),away=await joinPilot({browser:other,base,receipt},'Vela');
    assert.notEqual(home.pilot,away.pilot);
    await name(home,'Sundown');
    await name(away,'Morning Star');
    await join(away,second,officer);
    const [worldId,guard,nick]=await home.read('[p.planetId,p.fleet.commandStruct,p.name]');
    const [origin,raider,fleet]=await away.read('[p.planetId,p.fleet.commandStruct,p.fleetId]');
    assert.equal((await query('player/'+home.pilot)).Player.guildId,first.id);
    assert.equal((await query('player/'+away.pilot)).Player.guildId,second.id);
    assert.notEqual(worldId,origin);
    console.log('Two pilots at Sundown and Morning Star. Separate crews and stations verified.');
    if (relief || intervention) {
      const third=await openBrowser({w:390,h:844,mobile:true,dpr:1},{siteBase:base,
        flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost']});
      try {
        await third.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
        const ally=await joinPilot({browser:third,base,receipt},'Lyra');
        await name(ally,'Inlet');
        const thirdFleet=await ally.read('p.fleetId');
        assert.equal((await query('player/'+ally.pilot)).Player.guildId,first.id);
        if (intervention) {
          // All three are rivals. An arriving pilot who destroys Vela's
          // flagship may still be the next threat to Sundown.
          const rival=await found(world,undefined,true);
          assert.notEqual(second.id,rival.second.id);
          await join(ally,rival.second,rival.officer);
          await Promise.all([observe(home),observe(away),observe(ally)]);
          await deploy(away,worldId,nick);
          await home.until(`p.planet.Planet.locationListStart==='${fleet}'`);
          await away.press('pin-'+raider);
          const fire=fireAt(home,away);
          await fire(away,raider,guard);
          await home.press('play-battle');
          await fire(home,guard,raider);
          assert.equal(await health(raider),2);
          const incoming=await ally.read('p.fleet.commandStruct');
          await deploy(ally,worldId,nick);
          await ally.until(`!!$('${k('pin-'+raider)}') && p.fleet.locationListForward==='${fleet}'`);
          await ally.press('pin-'+incoming);
          await ally.press('pin-'+raider);
          await ally.until("!!$('[data-k=commit-fire]:enabled')");
          await sample(ally,third,'inlet-second-in-line');
          const story="a.screens().live?.returning";
          await home.until(story+`?.last?.flag==='${raider}' && `+story+'.last.hulls.some(s=>s.id===p.fleet.commandStruct && s.hp===2)');
          let height,hash;
          const displace=async()=>{
            await ally.press('commit-fire');
            height=await ally.committed('MsgStructAttack');
            hash=await ally.read("a.txq.jobs.find(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgStructAttack'))).hash");
            await away.until("!p.fleet.commandStruct && p.fleet.locationId===p.planetId");
            await ally.until(`p.fleet.locationId==='${worldId}' && !p.fleet.locationListForward`);
            assert.equal((await query('fleet/'+fleet)).Fleet.commandStruct,'');
            assert.equal((await query('planet/'+worldId)).Planet.locationListStart,thirdFleet);
            assert.equal(await health(guard),2);
          };
          if (liveIntervention) {
            const orders=await home.read('a.txq.jobs.map(j=>j.id)');
            await home.until(`!!$('${k('pin-'+raider)}') && !a.screens().live.field.reader.loading`);
            await home.press('pin-'+raider);
            await home.until("!!$('[data-k=commit-fire]')");
            await displace();
            assert.deepEqual(await home.read('a.txq.jobs.map(j=>j.id)'),orders,'The new visitor cannot inherit an order');
          } else {
            await browser.restart(displace);
            await browser.send('Page.navigate',{url:base+'/live'});
          }
          await home.until(`p?.playerId==='${home.pilot}' && p.planet?.Planet.locationListStart==='${thirdFleet}'`);
          const report=story+(liveIntervention?'?.sighting':'?.report');
          const clip=await home.until(report+'?.intervention',25000);
          assert.equal(BigInt(clip.height),height);
          assert.deepEqual(clip.beats.map(b=>[b.id,b.from.id,b.to.id,b.to.destroyed]),
            [[hash.toUpperCase()+':0:0',incoming,raider,true]]);
          assert.equal(await home.read(report+'.receipts.length'),0,'The two visitors fought each other');
          const line='Lyra destroyed Vela’s flagship';
          if (liveIntervention) {
            assert.equal(await home.read(`a.screens().live.watch.receipts.some(s=>s.id.includes('${hash.toUpperCase()}'))`),false);
            await home.until(`!!$('${k('pin-'+incoming)}') && !$('[data-k=commit-fire]') &&
              $('[data-k=notice]')?.textContent.includes('${line}')`,16000);
            assert.equal(await home.read(`window.duel.some(b=>b.id.startsWith('${hash.toUpperCase()}'))`),false,'Replay by choice');
            await sample(home,browser,'sundown-live-rivals');
            await home.press('tab-now');
          }
          await home.until(`$('[data-k=notice]')?.textContent.includes('${liveIntervention?'':'While away · '}${line}')`);
          if (liveIntervention) assert.doesNotMatch(await home.read("$('[data-k=notice]').textContent"),/While away/);
          assert.ok(await home.read("!!$('[data-k=Log].vy-new') && $('.voyage').dataset.report==='orbit'"));
          const now='[p.ore,p.fleet.commandStruct,p.planet.Planet.locationListStart,a.txq.jobs.length]';
          const before=await home.read(now);
          await home.press('notice');
          const replay=liveIntervention?'live-intervention':'return-intervention';
          await home.until(`!!$('${k(replay)}')`);
          assert.match(await home.read("$('.hl-drawer').innerText"),/Lyra destroyed Vela’s flagship/i);
          assert.match(await home.read("$('[data-k=return-orbit]').innerText"),/Lyra over Sundown/i);
          await sample(home,browser,'sundown-two-rivals');
          // Tap with a fresh reading in hand before the next paint.
          // A regular update of the same pilot must not eat this tap.
          assert.equal(await home.read(`(async()=>{
            await a.empire.refresh(p.playerId);
            const replaced=p!==a.empire.commander;
            $('${k(replay)}').click();
            return replaced;
          })()`),true);
          const battle='a.screens().live.world.battle';
          await home.until(battle+"?.replaying && !!$('[data-k=skip-harbor]')",9000);
          assert.equal(await home.read(battle+'.active.id'),clip.beats[0].id);
          await home.until("$('.hl-dock .hl-text h2')?.textContent==='Vela’s flagship lost'",9000);
          assert.match(await home.read("$('.hl-dock .hl-text p').textContent"),/Lyra’s Spearpoint → Vela’s Spearpoint/);
          await sample(home,browser,'sundown-visitor-replay');
          await home.press('skip-harbor');
          await home.until('!'+battle+".active && $('.hl-dock')?.innerText.includes('Lyra')");
          assert.deepEqual(await home.read(now),before,'Replay leaves the live raid, cargo and orders alone');
          await home.press('Log');
          await home.press('return-orbit');
          const pin=`$('${k('pin-'+incoming)}')`;
          await home.until(`${pin}?.offsetWidth && !$('${k('pin-'+raider)}')`);
          assert.deepEqual(await home.read(`((el)=>[el.querySelector('span').textContent,el.dataset.state,
            el.getAttribute('aria-label'),el.scrollWidth<=el.clientWidth])(${pin})`),
            ['Lyra','ready','Lyra · 6/6 · Land · In range · Spearpoint may counter',true],
            'Name the new visitor and the danger before Nova locks a target');
          assert.match(await home.read("$('.hf-info p').textContent"),/Lyra’s Spearpoint/);
          assert.equal(await home.read("!!$('[data-k=commit-fire]')"),false);
          await home.until('a.screens().live.world.damage?.smoke.count===12');
          assert.deepEqual(await home.read(`a.screens().live.world.hulls.map(m=>m.health).sort()`),
            [2,6],'Only Nova’s wounded flagship burns after the replay');
          await sample(home,browser,'sundown-new-threat');
          for (const b of [third,browser,other]) assert.deepEqual(b.problems,[]);
          console.log('Three rivals · Lyra displaced Vela. Nova replayed the shot and found Lyra in orbit.');
          return;
        }
        await deploy(away,worldId,nick);
        await home.until(`p.planet.Planet.locationListStart==='${fleet}'`);
        await away.press('pin-'+raider);
        await away.press('pin-'+guard);
        await away.until("!!$('[data-k=commit-fire]:enabled')");
        const before=await away.read('a.txq.jobs.length');
        await deploy(ally,origin,await away.read('p.name'),'Morning Star');
        await away.until(`p.planet.Planet.locationListStart==='${thirdFleet}' && !!$('[data-k=home-alarm]')`);
        await sample(away,other,'morning-warning');
        await away.press('home-alarm');
        await away.until("!!$('[data-k=raid-stay]') && !$('[data-k=commit-fire]')");
        assert.match(await away.read("$('.hf-hud').innerText"),/Morning Star/i);
        assert.match(await away.read(`$('${k('pin-'+raider)}').textContent`),/Vela/);
        assert.match(await away.read(`$('${k('pin-'+guard)}').textContent`),/Nova/);
        await ally.until("/Vela’s fleet is away/i.test($('.hf-hud')?.innerText)");
        await away.until("/Earliest breach in|Breach possible now/.test($('.hf-info')?.textContent)",12000);
        const opening=await query('work/raid/'+thirdFleet);
        assert.equal(opening.planetId,origin);
        assert.equal(opening.objectId,thirdFleet);
        assert.equal(opening.firstLegalHeight,await away.read('a.screens().live.breach.watch?.opens'));
        await Promise.all([sample(away,other,'morning-choice'),sample(ally,third,'inlet-orbit')]);
        await away.press('raid-stay');
        await away.until("!!$('.hr-strip') && !a.screens().live.field.source && !$('[data-k=commit-fire]')");
        assert.equal(await away.read('a.txq.jobs.length'),before);
        await away.press('home-alarm');
        await away.press('return');
        await away.click('.confirm-back .btn:not(.ghost)');
        await away.committed('MsgFleetMove');
        await home.until('!p.planet.Planet.locationListStart');
        await away.until(`p.fleet.locationId==='${origin}' && p.planet.Planet.locationListStart==='${thirdFleet}'`);
        await away.until("!a.screens().live.danger");
        assert.equal((await query('fleet/'+fleet)).Fleet.locationId,origin);
        assert.equal((await query('fleet/'+thirdFleet)).Fleet.locationId,origin);
        assert.equal(await health(guard),6);
        await sample(away,other,'morning-contact');
        // Reverse the roles. Vela was the raider. The same flagship must
        // now enter home defense, with no residual target over Sundown.
        const inbound=await ally.read('p.fleet.commandStruct');
        const beforeHP=await health(raider);
        assert.equal(beforeHP,6);
        assert.equal(await health(inbound),6);
        assert.equal(await away.read("!!$('[data-k=commit-fire]')"),false);
        // Lyra first scanned an empty harbor. The return itself must
        // reveal Vela before the ordinary 22 second scan interval.
        await ally.until(`!!$('${k('pin-'+raider)}') && !a.screens().live.field.failure &&
          !$('[data-k=commit-fire]')`,7500);
        assert.match(await ally.read("$('.hf-hud').innerText"),/Disable the flagship/i);
        await sample(ally,third,'inlet-returned-guard');
        await Promise.all([observe(away),observe(ally)]);
        await away.press('play-battle');
        await away.until(`!!$('${k('pin-'+inbound)}')`);
        await sample(away,other,'morning-defense');
        await fireAt(away,ally)(away,raider,inbound);
        assert.equal(await health(guard),6,'Sundown must have taken no damage');
        const afterHP=await health(raider);
        assert.ok(afterHP>0 && afterHP<beforeHP,'The returning flagship took counterfire');
        await away.until(`p.structs.get('${raider}')?.health===${afterHP}`);
        await ally.until(`p.structs.get('${inbound}')?.health===${await health(inbound)}`);
        await sample(ally,third,'inlet-damage');
        await recall(ally);
        await away.until("!p.planet.Planet.locationListStart");
        assert.equal((await query('fleet/'+thirdFleet)).Fleet.locationId,await ally.read('p.planetId'));
        await away.press('tab-now');
        await away.until("!$('[data-k=home-alarm]') && !$('.voyage[data-field=attack]')");
        await sample(away,other,'morning-clear');
        for (const b of [third,browser,other]) assert.deepEqual(b.problems,[]);
        console.log('Three pilots · Vela cancelled the shot at Sundown, defended Morning Star and took counterfire. Lyra returned to Inlet.');
      } catch(err) {
        console.error(await third.evaluate("document.querySelector('.voyage')?.innerText.slice(-500)"));
        throw err;
      } finally {await third.close();}
      return;
    }
    if (cargo) await storeOre(home,world,worldId);
    const rig=(returnShift || blockade) && await extractor(home,worldId);
    const queued="a.txq.jobs.filter(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgStructOreMinerComplete')))";
    if (deferred) {
      // Pause exactly between the worker queuing a genuine completion
      // and its first chance to sign. No fabricated work or receipts.
      await home.read(`(()=>{const off=a.txq.onChange(()=>{
        if (${queued}.length) {off();a.txq.setPaused(true);}
      });})()`);
      await home.press('pin-'+rig);
      await home.press('order-step');
      await home.committed('MsgStructActivate');
      await home.until(`a.txq.paused && ${queued}.length===1`,180000);
      assert.deepEqual(await home.read(`${queued}.map(j=>[j.attempts,!!j.hash])`),[[0,false]]);
    }
    if (rig) {
      await home.press('tab-now');
      await home.until(`p.steps.get('${rig}')?.hasOre && a.txq.active.length===${deferred?1:0}`);
    }
    await Promise.all([observe(home),observe(away)]);
    await deploy(away,worldId,nick);
    await home.until(`p.planet.Planet.locationListStart==='${fleet}'`);
    await home.until("$('.hl-dock').innerText.includes('Vela') && !$('.hl-pin[data-kind=slot]')");
    await Promise.all([sample(home,browser,'sundown-alert'),sample(away,other,'morning-approach')]);
    if (deferred) {
      await home.until(`p.steps.get('${rig}')?.submissionBlocker==='under_raid'`);
      const before=await home.read(queued+'[0].id');
      await home.press('play-orders');
      if (cancelFinish) {
        await cancelledShift(home,away,world,rig,queued,before);
        assert.deepEqual([...browser.problems,...other.problems],[]);
        return;
      }
      await home.press('resume');
      await home.click('.confirm-back .btn:not(.ghost)');
      await home.until(`!a.txq.paused && ${queued}[0]?.waitReason==='Orbit blocked' &&
        $('.ho-orders')?.textContent.includes('Orbit blocked')`);
      const height=await home.read('a.live.height');
      await home.until('a.live.height>='+String(height+3));
      assert.deepEqual(await home.read(`${queued}.map(j=>[j.id,j.status,j.attempts,!!j.hash])`),[[before,'waiting',0,false]]);
      assert.equal((await query('production/struct/'+rig)).production.progress,0);
      await sample(home,browser,'sundown-waiting');
      await recall(away);
      await home.until(`p.steps.get('${rig}')?.solvedToday && !a.txq.active.length`,90000);
      assert.deepEqual(await home.read(`${queued}.map(j=>[j.id,j.status,j.attempts])`),[[before,'success',1]]);
      assert.equal((await query('production/struct/'+rig)).production.progress,1);
      assert.equal(await home.read("a.txq.jobs.filter(j=>j.review?.kind==='mine').length"),1);
      assert.deepEqual([...browser.problems,...other.problems],[]);
      console.log('Paused completion · zero attempts during the blockade. The original order landed once after recall.');
      return;
    }
    if (blockade) {
      // Both pilots watch the same machine. The held step must survive a
      // withdrawal, but never post a credit while the visitor is present.
      const step=`p.steps.get('${rig}')`,read=()=>query('production/struct/'+rig);
      await home.press('pin-'+rig);
      const start='start-held-'+fleet;
      await home.until(`!!$('${k(start)}') && !!$('[data-k=rig-defend]')`);
      assert.match(await home.read("$('.hf-info').textContent"),/clear orbit for credit.*500 W to run/i);
      assert.doesNotMatch(await home.read("$('.hl-dock').textContent"),/Build Lasersword.*Started/);
      await away.press('raid-surface');
      await away.press('pin-'+rig);
      await away.until("$('.hf-info')?.textContent.includes('Rig idle')");
      const works=`a.screens().live.world.pool.get('${rig}')?.industry?.root.visible`;
      assert.equal(await away.read('!!'+works),false);
      await sample(home,browser,'sundown-choice');
      await home.press(start);
      await home.committed('MsgStructActivate');
      await home.until(step+"?.online && "+step+"?.submissionBlocker==='under_raid' && $('.hf-info').textContent.includes('Mining 1/3')");
      await away.until("$('.hf-info')?.textContent.includes('Mining · Orbit blocks credit')",6500);
      await away.until(works,2500);
      const {production:held}=await read();
      assert.equal(held.playerId,home.pilot);
      assert.equal(held.submissionBlocker,'under_raid');
      assert.equal(held.solvedToday,false);
      assert.equal(held.progress,0);
      assert.equal(held.job.step,1);
      assert.equal(await home.read("!!$('[data-k^=start-held-],[data-k=order-step]')"),false);
      await Promise.all([sample(home,browser,'sundown-held'),sample(away,other,'morning-blockade')]);
      await recall(away);
      await home.until(step+"?.solvedToday && !p.planet.Planet.locationListStart && $('.hf-info')?.textContent.includes('1/3 done')",180000);
      const {production:credit}=await read();
      assert.equal(credit.attempt,held.attempt);
      assert.equal(credit.progress,1);
      assert.equal(credit.solvedToday,true);
      assert.equal(credit.underRaid,false);
      assert.equal(await home.read("a.txq.jobs.filter(j=>j.review?.kind==='mine').length"),1);
      assert.equal(await home.read('p.ore'),0);
      assert.doesNotMatch(await home.read("$('.hl-dock').textContent"),/Starting step|Mine.*Started/);
      await sample(home,browser,'sundown-released');
      assert.deepEqual([...browser.problems,...other.problems],[]);
      console.log('Blockade · both pilots saw the rig come online. One held attempt credited after Vela left with no second activation.');
      return;
    }
    if (withdrawal) {
      // A quiet withdrawal with no net damage. Fail only the first history
      // read, then check the same interval against the actual private node.
      const story="a.screens().live?.returning";
      await home.until(story+`?.last?.flag==='${raider}'`);
      if (rig) await home.until(story+`?.last?.held?.id==='${rig}'`);
      const before=await home.read('[p.ore,p.structs.get(p.fleet.commandStruct).health]');
      await browser.restart(async()=>{
        await recall(away);
        await away.until('p.fleet.status==="onStation" && p.fleet.locationId===p.planetId');
        assert.equal((await query('fleet/'+fleet)).Fleet.locationId,origin);
        assert.ok(!(await query('planet/'+worldId)).Planet.locationListStart);
      });
      await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{
        const read=window.fetch.bind(window);
        window.absence=[];
        window.fetch=(...args)=>{
          const target=decodeURIComponent(String(args[0]?.url || args[0]));
          if (target.includes('/cosmos/tx/v1beta1/txs?query=tx.height>') && target.includes(' AND tx.height<=') &&
              !target.includes('message.action=') && window.absence.push(target)===1) {
            return Promise.resolve(new Response('',{status:503}));
          }
          return read(...args);
        };
      })()`});
      await browser.send('Page.navigate',{url:base+'/live'});
      await home.until(`p?.playerId==='${home.pilot}' && `+story+"?.report?.history==='missing' && !!$('[data-k=Log].vy-new')",25000);
      const jobs=await home.read("a.txq.jobs.map(j=>j.id)");
      await home.press('Log');
      await home.until("$('[data-k=return-status]')?.textContent.includes('Battle reports unavailable')");
      assert.doesNotMatch(await home.read("$('.hl-drawer').innerText"),/withdrew|destroyed|stole|took .* ore/i);
      await sample(home,browser,'sundown-silence');
      await home.press('return-status');
      await home.until("$('.hl-drawer')?.innerText.includes('Vela withdrew from orbit.')",20000);
      const queries=await home.read('window.absence');
      assert.equal(queries.length,2);
      assert.equal(queries[0],queries[1]);
      assert.deepEqual(await home.read('[p.ore,p.structs.get(p.fleet.commandStruct).health]'),before);
      assert.deepEqual(await home.read("a.txq.jobs.map(j=>j.id)"),jobs);
      assert.equal(await home.read(story+'.report.receipts.length'),0);
      assert.deepEqual(await home.read(story+'.report.lines'),rig?
        ['Vela withdrew from orbit.','Orbit clear · Lasersword at 0/3']:['Vela withdrew from orbit.']);
      assert.ok(await home.read("!$('[data-k=return-stand],[data-k=return-intervention],[data-k=return-orbit]')"));
      await sample(home,browser,'sundown-withdrawal');
      if (rig) {
        await home.press('return-shift');
        await home.until("!!$('[data-k=order-step]:enabled') && $('.hf-info h2')?.textContent==='Lasersword'");
        assert.deepEqual(await home.read('a.txq.jobs.map(j=>j.id)'),jobs,'An inspection cannot restart a rig');
        assert.equal((await query('production/struct/'+rig)).production.solvedToday,false);
        await sample(home,browser,'sundown-resume');
        await home.press('order-step');
        await home.committed('MsgStructActivate');
        await home.until(`p.steps.get('${rig}')?.solvedToday && !a.txq.active.length`,180000);
        const credit=(await query('production/struct/'+rig)).production;
        assert.equal(credit.playerId,home.pilot);
        assert.equal(credit.planetId,worldId);
        assert.equal(credit.progress,1);
        assert.equal(credit.solvedToday,true);
        await home.until("$('.hf-info')?.textContent.includes('1/3 done')");
        assert.doesNotMatch(await home.read('document.body.innerText'),/starting step|start mining · started/i);
        await sample(home,browser,'sundown-credit');
        console.log('Sundown · inspected the interrupted rig, then started it and earned the first credit.');
      }
      assert.deepEqual([...browser.problems,...other.problems],[]);
      console.log('Sundown · confirmed a withdrawal after an interrupted return. No shot, cargo change or automatic order.');
      return;
    }
    const fire=fireAt(home,away);
    await away.press('pin-'+raider);
    if (!cargo && !process.argv.includes('--last-stand')) {
      // While Vela has a lock, have the local station officer
      // cut Nova's supply just below the flagship's passive draw. Neither
      // player presses Scan. The berth stays occupied throughout.
      const threshold=await home.read('String(p.load+p.structsLoad-p.capacity)');
      const station=await home.read('p.substationId');
      const cap=value=>world.seed('alice','structs','substation-update-connection-capacity-maximum',station,String(value));
      assert.ok(BigInt(threshold)>1n);
      const power=value=>away.until(`a.screens().live.field.arena?.power.get('${home.pilot}')===${value} &&
        !a.screens().live.field.request && !a.screens().live.field.failure && !$('[data-k=commit-fire]')`,9000);
      await away.press('pin-'+guard);
      await away.until("!!$('[data-k=commit-fire]:enabled')");
      const orders=await away.read('a.txq.jobs.map(j=>j.id)');
      await cap(BigInt(threshold)-1n);
      await Promise.all([power(false),home.until('!p.gridPending && !p.online',9000)]);
      assert.deepEqual(await away.read('a.txq.jobs.map(j=>j.id)'),orders,'Losing a lock cannot issue an order');
      assert.ok((await query('struct/'+guard)).structAttributes.isOnline,'The flagship still holds orbit');
      assert.equal(await away.read(`a.screens().live.world.pool.get('${guard}').fx.uShade.value`),.32);
      assert.match(await away.read("$('.hf-hud').innerText"),/Enemy grid down/i);
      await home.until("$('.hl-dock').textContent.includes('can’t fire back') && $('.hl-dock').textContent.includes('Holding orbit')");
      assert.match(await home.read("$('.hl-dock').innerText"),/0\.001\s*W/);
      await Promise.all([sample(home,browser,'sundown-outage'),sample(away,other,'morning-outage')]);
      await fire(away,raider,guard);
      assert.equal(await health(raider),6,'No return fire with the station below demand');
      await cap(threshold);
      await Promise.all([power(true),home.until('!p.gridPending && p.online',9000)]);
      assert.equal(await away.read(`a.screens().live.world.pool.get('${guard}').fx.uShade.value`),.96);
      await sample(away,other,'morning-restored');
      console.log('Station · a 1 mW shortfall broke aim, the shot drew no counterfire and the flagship recovered at exact demand.');
    } else await fire(away,raider,guard);
    await home.press('play-battle');
    await home.until(`!!$('${k('pin-'+raider)}')`);
    await Promise.all([sample(home,browser,'sundown-battle'),sample(away,other,'morning-result')]);
    if (fronts) {
      // Leave a live lock over Sundown. Nova fires while Vela inspects
      // Morning Star, with no second visitor required to enable the trip.
      const ready="!!$('.hr-strip') && !a.screens().live.field.request && !a.screens().live.field.awaiting.size";
      await away.until(ready);
      if (!await away.read("!!$('[data-k^=arm-]')")) await away.press('pin-'+raider);
      await away.press('pin-'+guard);
      await away.until("!!$('[data-k=commit-fire]:enabled')");
      const unchanged='[a.txq.jobs.map(j=>j.id),window.duel.length]';
      const before=await away.read(unchanged);
      await away.press('tab-home');
      await away.until("$('[data-k=rejoin-raid]')?.textContent.includes('Sundown') && !$('[data-k=commit-fire]')");
      await fire(home,guard,raider);
      assert.deepEqual(await away.read(unchanged),before,'No shot or remote playback at home');
      await sample(away,other,'morning-hit');
      const [hp,counter]=await Promise.all([health(raider),health(guard)]);
      await home.until(`p.structs.get('${guard}')?.health===${counter} &&
        Number(a.screens().live.field.reader.exchange.arena?.structs.get('${raider}')?.structAttributes.health)===${hp}`,20000);
      await away.press('rejoin-raid');
      await away.until(ready+` && a.screens().live.world.pool.get('${raider}')?.health===${hp} &&
        a.screens().live.world.pool.get('${guard}')?.health===${counter}`);
      assert.ok(await away.read(`p.fleet.locationId==='${worldId}' && !a.screens().live.field.source &&
        !a.screens().live.field.targets.length && !$('[data-k=commit-fire]') && !$('.confirm-back')`));
      assert.deepEqual(await away.read(unchanged),before,'Rejoining cannot replay a hit or issue an order');
      await sample(away,other,'sundown-rejoin');
    } else await fire(home,guard,raider);
    if (cargo || process.argv.includes('--last-stand')) {
      assert.equal(await health(guard),2);
      assert.equal(await health(raider),2);
      if (!await away.read("!!$('[data-k^=arm-]')")) await away.press('pin-'+raider);
      if (night) {
        const story="a.screens().live?.returning";
        const homeFleet=await home.read('p.fleetId');
        await home.until(story+"?.last?.hulls.some(s=>s.id===p.fleet.commandStruct && s.hp===2)");
        let final,haul;
        await browser.restart(async()=>{
          console.log('Sundown pilot has closed the game. Last sighting · 2 HP.');
          await away.press('pin-'+guard);
          await away.press('commit-fire');
          final=await away.committed('MsgStructAttack');
          await away.until('p.ore===1 && p.fleet.locationId===p.planetId',180000);
          haul=await away.committed('MsgPlanetRaidComplete');
          assert.equal((await query('fleet/'+homeFleet)).Fleet.commandStruct,'');
          assert.equal(Number((await query('player/'+home.pilot)).gridAttributes.ore || 0),0);
        });
        // Ask the real LCD for just one row on the initial page. The
        // reported total should trigger the narrow history searches.
        // Refresh the same pilot while the first response is in flight.
        await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{
          const real=window.fetch.bind(window);
          window.recoveredPages=[];
          window.fetch=async (...args)=>{
            const target=decodeURIComponent(String(args[0]?.url || args[0]));
            const history=target.includes('/cosmos/tx/v1beta1/txs?query=tx.height>') && target.includes(' AND tx.height<=');
            const narrow=history && target.includes('message.action=');
            if (history && !narrow) args[0]=String(args[0]).replace('&limit=64','&limit=1');
            const response=await real(...args);
            if (narrow) {
              const rows=(await response.clone().json()).tx_responses;
              window.recoveredPages.push([target.includes('MsgStructAttack')?'attack':target.includes('MsgFleetMove')?'move':'cargo',rows.map(r=>r.height)]);
            } else if (history) {
              window.firstPageSize=(await response.clone().json()).tx_responses.length;
              const app=window.__structs, old=app.empire.commander;
              await app.empire.refresh(old.playerId);
              const end=Date.now()+4000;
              while (old===app.empire.commander && Date.now()<end)
                await new Promise(resolve=>setTimeout(resolve,40));
              window.refreshedWhileAway=old!==app.empire.commander &&
                old.playerId===app.empire.commander?.playerId;
            }
            return response;
          };
        })()`});
        await browser.send('Page.navigate',{url:base+'/live'});
        await home.until("p?.playerId==='"+home.pilot+"' && !!$('.voyage[data-mode=command]') && !p.fleet?.commandStruct");
        await home.until('window.refreshedWhileAway===true',15000);
        await home.until(story+"?.report?.receipts.length>=2",22000);
        const recovered=await home.read(story+'.report');
        assert.equal(await home.read('window.firstPageSize'),1);
        const pages=await home.read('window.recoveredPages');
        assert.deepEqual(pages.map(([kind])=>kind).sort(),['attack','cargo','move']);
        for (const [kind,height] of [['attack',final],['cargo',haul]])
          assert.ok(pages.some(([name,heights])=>name===kind && heights.includes(String(height))));
        assert.ok(recovered.rebuild);
        assert.ok(recovered.receipts.every(s=>!s.urgent && s.playerId===away.pilot));
        assert.ok(recovered.receipts.some(s=>s.id.startsWith('shot:') && BigInt(s.height)===final && /destroyed Spearpoint/.test(s.line)));
        assert.ok(recovered.receipts.some(s=>s.id.startsWith('theft:') && BigInt(s.height)===haul && /1 ore/.test(s.line)));
        await home.until("!!$('[data-k=notice]') && $('[data-k=notice]').innerText.includes('Vela')");
        assert.equal(await home.read("!!a.screens().live.world.battle?.active"),false);
        await sample(home,browser,'sundown-awake');
        await home.press('notice');
        await home.until("!!$('[data-k=return-rebuild]')");
        assert.match(await home.read("$('.hl-drawer').innerText"),/Vela took 1 ore/);
        assert.match(await home.read("$('.hl-drawer').innerText"),/Vela destroyed Spearpoint/);
        assert.equal(await home.read("$('.hl-drawer').innerText.split('Vela took 1 ore').length"),2);
        await home.until("!!$('[data-k=return-stand]')",8000);
        await sample(home,browser,'sundown-history');
        const theft=recovered.receipts.find(s=>s.id.startsWith('theft:'));
        await scoutCargo(home,browser,'record-'+theft.id,'Morning Star',1,'sundown-cold-scout');
        await home.press('return-stand');
        await home.until("a.screens().live.world.battle?.replaying && !!$('[data-k=skip-harbor]')",9000);
        const battle="a.screens().live.world.battle";
        assert.deepEqual(await home.read('['+battle+'.active.from.id,'+battle+'.active.to.id]'),[raider,guard]);
        await home.until("$('.hl-dock').innerText.toLowerCase().includes('replay')");
        assert.match(await home.read("$('.hl-dock').innerText"),/Vela’s Spearpoint.*Nova’s Spearpoint/s);
        await sample(home,browser,'sundown-final-hit');
        await home.press('skip-harbor');
        await home.until('!'+battle+'.active');
        assert.ok(await home.read('p.ore===0 && !p.fleet.commandStruct && !a.txq.active.length'));
        await home.press('Log');
        await home.press('return-rebuild');
        await home.until("$('.hf-info')?.textContent.includes('Spearpoint')");
        assert.ok(await home.read('p.ore===0 && !a.txq.active.length'));
        assert.equal(await home.read("document.querySelectorAll('.hl-pin[data-kind=slot]').length"),1);
        await sample(home,browser,'sundown-berth');
        assert.deepEqual(browser.problems,[]);
        assert.deepEqual(other.problems,[]);
        console.log('Cold return · matched both private receipts, manual harbor replay, unchanged hold, flagship berth reached.');
        return;
      }
      if (manual) await away.read('a.pow.save({autoSubmit:false})');
      const breach=await fire(away,raider,guard,true);
      const homeFleet=await home.read('p.fleetId');
      await home.until("!!$('[data-k=field-rebuild]') && !p.fleet.commandStruct",20000);
      assert.equal((await query('fleet/'+homeFleet)).Fleet.commandStruct,'');
      assert.match(await home.read("$('.hf-info').textContent"),/Spearpoint lost/);
      // With accelerated blocks the last counter can outlast a breach.
      // Compare the actual frames during and after impact to the live read.
      assert.ok(['waiting','eligible'].includes(breach.status));
      assert.equal(breach.planetId,worldId);
      await home.until('window.openings.length>0',5000);
      assert.equal(breach.firstLegalHeight,await home.read('window.openings[0].opens'));
      console.log('Sundown · the defender saw the breach window before resolution.');
      await sample(home,browser,'sundown-loss');
      await sample(away,other,'morning-last-stand');
      if (cargo) {
        if (manual) {
          await away.press('rejoin-raid');
          const finish=await away.until("$('[data-k^=finish-raid]:enabled')?.dataset.k",180000);
          assert.equal(await away.read("a.txq.jobs.some(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgPlanetRaidComplete')))"),false);
          assert.equal(await home.read('p.ore'),1);
          await sample(away,other,'sundown-open');
          await away.press(finish);
        }
        await away.until('p.ore===1 && p.fleet.locationId===p.planetId',180000);
        await home.until('p.ore===0 && !p.planet.Planet.locationListStart');
        await home.until('!a.screens().live.danger');
        await away.committed('MsgPlanetRaidComplete');
        for (const [pilot,ore] of [[home,0],[away,1]]) {
          const state=await query('player/'+pilot.pilot);
          assert.equal(Number(state.gridAttributes.ore || 0),ore);
        }
        console.log('Sundown lost one ore. Morning Star gained one. Both clients and the node agree.');
        if (fronts) {
          const orders="a.txq.jobs.filter(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgStructAttack'))).length";
          assert.equal(await home.read(orders),1);
          assert.equal(await away.read(orders),2);
          const transfers=await away.read(`a.txq.jobs.filter(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgPlanetRaidComplete')))
            .map(j=>j.events.filter(e=>e.type==='EventOreTheft').map(e=>{
              const t=e.data.eventOreTheftDetail || e.data;
              return [t.thiefPlayerId,t.victimPlayerId,String(t.amount)];
            }))`);
          assert.deepEqual(transfers,[[[away.pilot,home.pilot,'1']]],'One completed raid and one transfer');
          assert.equal((await query('fleet/'+fleet)).Fleet.locationId,origin);
          await away.until("p.fleet.status==='onStation' && !$('[data-k=rejoin-raid]') && !$('[data-k=commit-fire]')");
          await away.press('tab-now');
        }
        await away.until("$('.hl-dock')?.innerText.includes('1 ore') && !!$('[data-k=\"/command/refine\"]')",17000);
        assert.doesNotMatch(await away.read("$('.hl-dock').innerText"),/incoming fire/i);
        assert.doesNotMatch(await home.read("$('.hl-dock').innerText"),/Fire from Spearpoint/);
        await home.until("$('[data-k=hold-loss]')?.textContent.includes('Vela took 1 ore from you')",15000);
        await away.until("$('.hl-dock')?.innerText.includes('You took 1 ore from Nova')");
        assert.match(await away.read("$('.hl-dock').innerText"),/You took 1 ore from Nova.*Defender.*\+1 ore/is);
        await sample(home,browser,'sundown-empty');
        await sample(away,other,'morning-return');
        assert.equal(await away.read(`[...document.querySelectorAll('.hl-pin[data-kind=planet] span')].some(el=>
          el.textContent==='Morning Star' && el.clientWidth && el.scrollWidth>el.clientWidth+1)`),false);
        await scoutCargo(away,other,'pilot-history','Sundown',0,'morning-scout');
        await scoutCargo(home,browser,'hold-loss','Morning Star',1,'sundown-scout');
        assert.ok(await home.read("!!$('[data-k=field-rebuild]') && !p.fleet.commandStruct"));
        await away.press('/command/refine');
        await away.until("$('.hf-info')?.textContent.includes('Place Greybox')");
        assert.ok(await away.read('p.ore===1 && !a.txq.active.length'));
        await sample(away,other,'morning-refine');
        assert.deepEqual(browser.problems,[]);
        assert.deepEqual(other.problems,[]);
        return;
      }
      await home.press('field-rebuild');
      await home.until("!!$('[data-k=commit-build]:enabled')",15000);
      const builds="a.txq.jobs.filter(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgStructBuildInitiate')))";
      assert.equal(await home.read(builds+'.length'),0);
      await home.press('commit-build');
      await home.committed('MsgStructBuildInitiate');
      assert.equal(await home.read(builds+'.length'),1);
      const replacement=await home.until("p.fleet.commandStruct && p.fleet.commandStruct!=='"+guard+"' && p.fleet.commandStruct");
      const fresh=await query('struct/'+replacement);
      assert.equal(fresh.Struct.owner,home.pilot);
      assert.equal(Number(fresh.Struct.type),1);
      assert.equal(fresh.Struct.locationId,homeFleet);
      assert.equal(fresh.Struct.operatingAmbit,'land');
      await home.until("$('.hf-info')?.textContent.includes('Under construction')");
      assert.match(await home.read("$('.hf-info').textContent"),/Spearpoint/);
      await sample(home,browser,'sundown-rebuild');
      console.log('Replacement flagship started at Sundown. Original hull retired.');
      await home.until("p.structs.get('"+replacement+"')?.built",300000);
      const ready=await query('struct/'+replacement);
      assert.ok(ready.structAttributes.isBuilt);
      assert.equal((await query('fleet/'+homeFleet)).Fleet.commandStruct,replacement);
      await home.until("$('.hf-info')?.textContent.includes('6/6 HP')");
      assert.match(await home.read("$('.hf-info').textContent"),/Spearpoint/);
      await sample(home,browser,'sundown-restored');
      assert.deepEqual(browser.problems,[]);
      assert.deepEqual(other.problems,[]);
      console.log('New flagship confirmed on the node.');
      return;
    }
    await recall(away);
    await away.until('p.fleet.status==="onStation" && p.fleet.locationId===p.planetId');
    await home.until('!p.planet.Planet.locationListStart');
    assert.equal((await query('fleet/'+fleet)).Fleet.locationId,origin);
    await Promise.all([sample(home,browser,'sundown-quiet'),sample(away,other,'morning-home')]);
    assert.deepEqual(browser.problems,[]);
    assert.deepEqual(other.problems,[]);
    console.log('Fleet home. No raider at Sundown.');
  } catch (e) {
    for (const b of [browser,other]) {
      console.error(await b.evaluate("document.querySelector('.voyage')?.innerText.slice(-520)"));
      console.error(await b.evaluate("JSON.stringify(window.duel)"));
    }
    throw e;
  } finally {await other.close();}
},cargo?{shortDays:true,blockTime:'210ms'}:{twoVisitors:intervention});
