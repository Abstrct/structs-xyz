/** Follow Helion's production controls. Only the first shift is also
 * used by the original setup.sh campaign. Longer stories always start
 * their own node, site, browser and pilot. */
import assert from 'node:assert/strict';
import { sleep } from '../studio/cdp.mjs';
import { joinPilot, privateWorld } from './privateWorld.mjs';

export async function privateShifts(route) {
  assert.ok(route==='--week' || route==='--crossing');
  await privateWorld(async world=>{
    let stage='joining the temporary guild';
    try {
      await world.guard();
      const ui=await joinPilot(world,'Nova');
      await ui.committed('MsgPlanetExplore');
      const guard=async label=>{
        stage=label;
        await world.guard();
        assert.ok(await ui.read(`location.origin===${JSON.stringify(new URL(world.base).origin)} &&
          location.pathname==='/live' && p?.playerId===${JSON.stringify(ui.pilot)} &&
          p.address===a.wallet.active?.address && a.wallet.unlocked`));
      };
      await guard('checking the first colony');
      await playShifts({...ui,guard,browser:world.browser,query:world.query,chain:world.chain},route);
      await guard('checking the final colony');
      assert.equal(world.browser.problems.length,0);
    } catch (error) {
      // A rejected order or signup can contain account or transaction
      // details. Report only the game stage and the failed assertion site.
      const line=error?.stack?.match(/shifts\.mjs:(\d+):\d+/)?.[1];
      throw Error('Private campaign stopped while '+stage+(line?' (shifts.mjs line '+line+')':''));
    }
  },{shortDays:true,blockTime:'100ms'});
}

export async function playShifts(ui,route) {
  const {read,press,until,query,guard,committed}=ui;
  const crossing=route==='--crossing';
  if (route) assert.ok(committed && guard && ui.browser && ui.click);
  await until("!!$('.voyage[data-mode=command] [data-k=play-build]') && !!p?.planet && !!p.fleet?.commandStruct");
  const [player,home,flagship]=await read('[p.playerId,p.planetId,p.fleet.commandStruct]');
  assert.match(home,/^2-\d+$/);
  assert.match(flagship,/^5-\d+$/);
  const inventory=()=>query('player/'+player);
  const planet=id=>query('planet/'+id);
  const alpha=p=>BigInt(p.playerInventory?.rocks?.amount || 0);
  const ore=p=>Number(p.gridAttributes?.ore || 0);
  const check=async()=>{
    assert.equal(await read('location.pathname'),'/live');
    assert.doesNotMatch(await read("$('.voyage').innerText"),/\b\d+-\d+\b|\bslot\s*\d+\b/i);
  };
  const working="!!$('[data-k=order-step]:enabled')";
  const caption="$('.hf-info')?.textContent";
  const builds="a.txq.jobs.filter(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgStructBuildInitiate')))";

  async function build(type,world,blueprint=false) {
    const extractor=type===14;
    await guard?.(extractor?'building Lasersword':'building Greybox');
    await press(blueprint?'/command/refine':extractor?'play-build':'tab-home');
    if (blueprint) await until("$('.hf-hud')?.textContent.includes('Place Greybox')");
    await press('layer-land');
    const pad=`$('[data-k^="pin-${world}:land:"][data-state="open"]')`;
    await until('!!'+pad);
    const pin=await read(pad+'.dataset.k');
    await press(pin);
    if (!blueprint) await press('plan-'+type);
    await check();
    const prior=extractor?0:1;
    assert.equal(await read(builds+'.length'),prior,'A preview never places a build');
    await press('commit-build');
    assert.equal(await read("!!$('.confirm-back')"),false);
    await until(`${builds}.some(j=>j.status==='success' && Number(j.msgs[0].value.structTypeId)===${type})`);
    await committed?.('MsgStructBuildInitiate');
    const machine=`[...p.structs.values()].find(s=>s.typeId===${type} && s.built && s.locationId===p.planetId)`;
    await until('!!'+machine,900000);
    await committed?.('MsgStructBuildComplete');
    const id=await read(machine+'.id');
    assert.match(id,/^5-\d+$/);
    const {Struct:s,structAttributes:a}=await query('struct/'+id);
    assert.deepEqual([s.id,s.owner,s.locationId,Number(s.type),s.operatingAmbit,Number(s.slot)],
      [id,player,world,type,'land',Number(pin.split(':').at(-1))]);
    assert.ok(a.isBuilt && !a.isDestroyed);
    assert.equal(await read(builds+'.length'),prior+1);
    await press('pin-'+id);
    if (extractor) {
      await press('rig-support');
      await until("!!$('.supply-view')");
      await check();
      await press('Close');
    }
    return id;
  }

  async function work(rig,kind,credits) {
    const required=kind==='mine'?3:6;
    const state=`p.steps.get('${rig}')`;
    let previous;
    for (let i=0;i<credits;i++) {
      const step=i%required+1;
      const label=kind+' shift '+(i+1)+' of '+credits;
      await guard?.('waiting for '+label);
      // Let a short first day roll over before starting a run. Never
      // compensate for a missed credit by clicking the same shift twice.
      await until(`${working} && ${state}?.nextStep===${step} && !a.txq.active.length &&
        p.day.deadline*1000-a.live.now()>${route?14000:7000} && ${caption}?.includes('Step ${step}/${required}')`,120000);
      await guard?.('crediting '+label);
      const [day,selected]=await read('[p.day.day,a.screens().live.field?.inspectedId]');
      assert.equal(selected,rig);
      if (previous) assert.equal(BigInt(day),BigInt(previous)+1n);
      const status=()=>query('production/struct/'+rig);
      const ready=await status();
      assert.equal(ready.window.day,day);
      if (route) {
        assert.equal(ready.window.chainId,ui.chain);
        assert.equal(Number(ready.window.rules.windowSeconds),24);
      }
      assert.equal(ready.production.nextStep,step);
      assert.equal(ready.production.solvedToday,false);
      await check();
      await press('order-step');
      if (committed) {
        const start=await committed('MsgStructActivate');
        const credit=await committed(kind==='mine'?'MsgStructOreMinerComplete':'MsgStructOreRefineryComplete');
        assert.ok(credit>start);
      }
      const progress=step%required;
      const line=progress?progress+'/'+required+' done · Resume in':'Done today · Next shift in';
      await until(`${state}?.solvedToday && ${state}.progress===${progress} && !${working} && ${caption}?.includes('${line}')`,90000);
      const [machine,owner]=await Promise.all([status(),query('production/player/'+player)]);
      for (const record of [machine.production,owner[kind]]) {
        assert.deepEqual([record.playerId,record.planetId,record.structId,record.solvedDay,record.solvedToday,record.required,record.progress],
          [player,home,rig,day,true,required,progress]);
      }
      assert.equal(await read(`a.txq.jobs.filter(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgStructActivate') && m.value.structId==='${rig}')).length`),i+1);
      await check();
      previous=day;
      console.log('Node confirmed '+label+'.');
    }
  }

  if (route) {
    assert.equal(ore(await planet(home)),5);
    assert.equal(ore(await inventory()),0);
  }
  const mine=await build(14,home);
  await work(mine,'mine',crossing?15:route?3:1);
  if (!route) return;
  const cargo=crossing?5:1;
  await until(`p.ore===${cargo}`);
  const before=await inventory();
  assert.equal(ore(before),cargo);
  assert.equal(ore(await planet(home)),5-cargo);
  if (!crossing) {
    const refinery=await build(15,home);
    await work(refinery,'refine',6);
    await until(`!p.ore && p.alpha===${alpha(before)+1000000n}n`);
    const after=await inventory();
    assert.equal(ore(after),0);
    assert.equal(alpha(after)-alpha(before),1000000n);
    assert.equal(ore(await planet(home)),4);
    console.log('One ore refined into one Alpha on the original world.');
    return;
  }

  const {browser,click}=ui;
  const trips="a.txq.jobs.filter(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgPlanetExplore')))";
  const fleetId=before.Player.fleetId;
  const count=await read(trips+'.length');
  assert.equal(count,1);
  await press('tab-now');
  const ready="!!$('[data-k=explore]:enabled') && !a.txq.active.length && !a.screens().live.pending";
  await until(ready);
  await guard('checking the cost of departure');
  await press('explore');
  await until("!!$('.confirm-back .danger')",12000);
  const text=await read("$('.confirm-back').innerText");
  assert.match(text,/Lasersword.*5 stored ore/is);
  assert.doesNotMatch(text,/\b\d+-\d+\b|\bslot\s*\d+\b/i);
  await click('.confirm-back .ghost');
  await until(ready+" && !$('.confirm-back')");
  assert.equal(await read(trips+'.length'),count);
  assert.equal((await inventory()).Player.planetId,home);
  assert.equal((await query('fleet/'+fleetId)).Fleet.locationId,home);
  await press('explore');
  await until("!!$('.confirm-back .danger')");
  assert.equal(await read("$('.confirm-back').innerText"),text);
  await guard('leaving the depleted colony');
  await click('.confirm-back .danger');
  await until(`${trips}.length===${count+1} && ['pending','success'].includes(${trips}.at(-1).status)`);
  // Reload once a signed departure exists. Never issue a second move.
  await browser.send('Page.reload',{ignoreCache:true});
  await sleep(900);
  await until(`p?.playerId==='${player}' && p.planetId && p.planetId!=='${home}' &&
    p.fleet?.locationId===p.planetId && !!$('.voyage[data-mode=command]')`,120000);
  await guard('recovering the crossing');
  await committed('MsgPlanetExplore');
  await until("$('.hl-dock')?.textContent.includes('Refine the cargo')");
  assert.equal(await read(trips+'.length'),count+1);
  const next=await read('p.planetId');
  assert.deepEqual(await read('[p.fleet.id,p.fleet.commandStruct,p.ore,String(p.alpha)]'),[fleetId,flagship,5,String(alpha(before))]);
  assert.equal(await read(`p.structs.has('${mine}')`),false);
  const [pilot,{Fleet:f},former,current]=await Promise.all([inventory(),query('fleet/'+fleetId),planet(home),planet(next)]);
  assert.deepEqual([pilot.Player.planetId,pilot.Player.fleetId,ore(pilot),alpha(pilot)],[next,fleetId,5,alpha(before)]);
  assert.deepEqual([f.owner,f.locationId,f.status,f.commandStruct],[player,next,'onStation',flagship]);
  assert.equal(former.Planet.status,'complete');
  assert.equal(current.Planet.owner,player);
  assert.ok(current.Planet.status==='active' && ore(current)>0);
  const refinery=await build(15,next,true);
  await until(`${working} && a.screens().live.field?.inspectedId==='${refinery}'`);
  await check();
  assert.equal(await read(trips+'.length'),count+1);
  console.log('Fresh colony confirmed with the original flagship, five ore and Greybox ready to refine.');
}
