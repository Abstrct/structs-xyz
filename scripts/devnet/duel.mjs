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
const cargo=night || process.argv.includes('--cargo');
const shots=process.env.STUDIO_DUEL_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
const k=id=>'[data-k="'+id+'"]';
async function sample(pilot,browser,label) {
  assert.equal(await pilot.read('location.pathname'),'/live');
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
    const v=a.screens().live;
    const capture=()=>{
      const b=v.world.battle?.active || v.field?.stage?.beat;
      if (b && window.duel.at(-1)?.id!==b.id) window.duel.push({id:b.id,from:b.from.id,to:b.to.id,damage:b.damage,destroyed:!!b.to.destroyed});
      requestAnimationFrame(capture);
    };capture()})()`);
}

// Put real ore at stake. Build the extractor and run all three shifts before
// the ships meet. No credits or dummy results supplied by the test.
async function storeOre(p,world,planet) {
  await p.press('play-build');
  await p.press(await p.until(`$('[data-k^="pin-${planet}:"][data-state="open"]')?.dataset.k`));
  await p.press('plan-14');
  await p.press('commit-build');
  await p.committed('MsgStructBuildInitiate');
  const id=await p.until('[...p.structs.values()].find(s=>s.typeId===14 && s.built)?.id',180000);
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

await privateWorld(async world=>{
  const {browser,base,query,receipt}=world;
  const {first,second,officer}=await found(world);
  const other=await openBrowser({w:1360,h:820,mobile:false},{siteBase:base,
    flags:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const health=async id=>Number((await query('struct/'+id)).structAttributes.health);
  const fireAt=(home,away)=>async(p,from,to,last=false)=>{
    const before=await health(to);
    const shot=`window.duel.filter(b=>b.from==='${from}' && b.to==='${to}')`;
    const i=await home.read(shot+'.length');
    await p.press('pin-'+to);
    await p.until("!!$('[data-k=commit-fire]:enabled')",15000);
    await p.press('commit-fire');
    await p.committed('MsgStructAttack');
    // Once a wreck is removed the old struct query is unavailable.
    // For the final shot require both destruction receipts and a cleared berth.
    const after=last?0:await health(to);
    assert.ok(after<before,'Node reports damage');
    await Promise.all([home,away].map(q=>q.until(shot+'.length>'+i,12000)));
    const [a,b]=await Promise.all([home,away].map(q=>q.read(shot+'.at(-1)')));
    assert.equal(a.damage,before-after);
    assert.equal(a.destroyed,last);
    assert.deepEqual(a,b);
    console.log((p===home?'Home':'Away')+' salvo seen by both players · '+before+' → '+after+' HP');
    await Promise.all([home.until('!a.screens().live.world.battle?.active'),away.until('!a.screens().live.field?.stage?.beat')]);
  };
  try {
    await other.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    const home=await joinPilot(world,'Nova'),away=await joinPilot({browser:other,base,receipt},'Vela');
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
    if (relief) {
      const third=await openBrowser({w:390,h:844,mobile:true,dpr:1},{siteBase:base,
        flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost']});
      try {
        await third.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
        const ally=await joinPilot({browser:third,base,receipt},'Lyra');
        await name(ally,'Inlet');
        const thirdFleet=await ally.read('p.fleetId');
        assert.equal((await query('player/'+ally.pilot)).Player.guildId,first.id);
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
    await Promise.all([observe(home),observe(away)]);
    await deploy(away,worldId,nick);
    await home.until(`p.planet.Planet.locationListStart==='${fleet}'`);
    await home.until("$('.hl-dock').innerText.includes('Vela') && !$('.hl-pin[data-kind=slot]')");
    await Promise.all([sample(home,browser,'sundown-alert'),sample(away,other,'morning-approach')]);
    const fire=fireAt(home,away);
    await away.press('pin-'+raider);
    await fire(away,raider,guard);
    await home.press('play-battle');
    await home.until(`!!$('${k('pin-'+raider)}')`);
    await Promise.all([sample(home,browser,'sundown-battle'),sample(away,other,'morning-result')]);
    await fire(home,guard,raider);
    if (cargo || process.argv.includes('--last-stand')) {
      assert.equal(await health(guard),2);
      assert.equal(await health(raider),2);
      if (!await away.read("!!$('[data-k^=arm-]')")) await away.press('pin-'+raider);
      if (night) {
        const story="a.screens().live.returning";
        const homeFleet=await home.read('p.fleetId');
        await home.until(story+".last?.hulls.some(s=>s.id===p.fleet.commandStruct && s.hp===2)");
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
        // Hold only the history response while the live client takes a
        // fresh reading. No events or identities are supplied by the test.
        await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{
          const real=window.fetch.bind(window);
          window.fetch=async (...args)=>{
            const target=decodeURIComponent(String(args[0]?.url || args[0]));
            const response=await real(...args);
            if (target.includes('/cosmos/tx/v1beta1/txs?query=tx.height>')) {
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
      await fire(away,raider,guard,true);
      const homeFleet=await home.read('p.fleetId');
      await home.until("!!$('[data-k=field-rebuild]') && !p.fleet.commandStruct",20000);
      assert.equal((await query('fleet/'+homeFleet)).Fleet.commandStruct,'');
      assert.match(await home.read("$('.hf-info').textContent"),/Spearpoint lost/);
      await sample(home,browser,'sundown-loss');
      await sample(away,other,'morning-last-stand');
      if (cargo) {
        await away.until('p.ore===1 && p.fleet.locationId===p.planetId',180000);
        await home.until('p.ore===0 && !p.planet.Planet.locationListStart');
        await away.committed('MsgPlanetRaidComplete');
        for (const [pilot,ore] of [[home,0],[away,1]]) {
          const state=await query('player/'+pilot.pilot);
          assert.equal(Number(state.gridAttributes.ore || 0),ore);
        }
        console.log('Sundown lost one ore. Morning Star gained one. Both clients and the node agree.');
        await away.until("$('.hl-dock')?.innerText.includes('1 ore') && !!$('[data-k=\"/command/refine\"]')",17000);
        assert.doesNotMatch(await away.read("$('.hl-dock').innerText"),/incoming fire/i);
        assert.doesNotMatch(await home.read("$('.hl-dock').innerText"),/Fire from Spearpoint/);
        await home.until("$('[data-k=hold-loss]')?.textContent.includes('Vela took 1 ore')",15000);
        await sample(home,browser,'sundown-empty');
        await sample(away,other,'morning-return');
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
},cargo?{shortDays:true,blockTime:'210ms'}:{});
