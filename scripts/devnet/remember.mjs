/** One real mining credit, then a full day passes with Chrome shut.
 * All accounts, currency and the browser profile belong to this run. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {joinPilot,privateWorld} from './privateWorld.mjs';
import {sleep} from '../studio/cdp.mjs';

const shots=process.env.REMEMBER_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
await privateWorld(async world=>{
  const {browser,base,query}=world;
  const {read,until,press,pilot,committed}=await joinPilot(world,'Reef');
  const snap=async name=>{
    assert.equal(await read('location.pathname'),'/live');
    assert.doesNotMatch(await read("$('.voyage').innerText"),/\b\d+-\d+\b|\bslot\s*\d+\b/i);
    if (shots) writeFileSync(shots+'/remember-'+name+'.jpg',await browser.shot('jpeg',92));
  };
  const planet=await until('p.fleet?.commandStruct && p.planet && p.planetId');
  await press('play-build');
  await press('layer-land');
  await press(await until(`$('[data-k^="pin-${planet}:land:"][data-state="open"]')?.dataset.k`));
  await press('plan-14');
  await press('commit-build');
  await committed('MsgStructBuildInitiate');
  console.log('Building the extractor');
  const id=await until('[...p.structs.values()].find(s=>s.typeId===14 && s.built)?.id',900000);
  const step='p.steps.get('+JSON.stringify(id)+')';
  await press('pin-'+id);
  await until(step+"?.nextStep===1 && !!$('[data-k=order-step]:enabled') && p.day.deadline*1000-a.live.now()>14000",90000);
  await press('order-step');
  await committed('MsgStructActivate');
  await until(step+"?.solvedToday && !a.txq.active.length");
  const production=()=>query('production/struct/'+id);
  const {production:credited,window}=await production();
  assert.equal(credited.playerId,pilot);
  assert.equal(credited.planetId,planet);
  assert.equal(credited.solvedToday,true);
  assert.equal(credited.progress,1);
  console.log('First credit recorded. Choosing a local return.');
  await until("$('.hf-info')?.textContent.includes('2 credits left')");
  const label=await read("$('.hf-info').textContent");
  assert.match(label,/local .* UTC/);
  await snap('offer');
  const jobs=await read('a.txq.jobs.length');
  await press('remember-rig');
  await until("$('[data-k=remember-rig]')?.textContent.includes('Forget Lasersword')");
  await snap('saved');
  assert.equal(await read('a.txq.jobs.length'),jobs);
  const old=browser.pid;
  await browser.restart(async()=>{
    // No timers, tabs or workers running. Wait for the first full missed
    // shift on the node rather than adjusting any local production data.
    for(let i=0;i<130;i++) {
      const status=await production();
      if (Number(status.window.day)>Number(window.day)+1) {
        assert.equal(status.production.progress,0);
        assert.equal(status.production.solvedToday,false);
        return;
      }
      await sleep(750);
    }
    throw Error('The private world did not start its third day');
  });
  assert.notEqual(browser.pid,old);
  console.log('A full shift passed. Returning with a fresh browser process.');
  await browser.send('Page.navigate',{url:base+'/live'});
  await sleep(600);
  await until("!$('#boot,.dc-now-loading') && !!$('.voyage[data-mode=command][data-tab=now]') && !!$('[data-k=return-rig]')");
  assert.equal(await read('p.playerId'),pilot);
  assert.equal(await read('p.planetId'),planet);
  assert.match(await read("$('[data-k=return-rig]').textContent"),/Return to Lasersword.*Run reset.*0\/3/);
  assert.equal(await read('a.txq.active.length'),0);
  assert.equal(await read('a.screens().live.focus'),'');
  await snap('reset');
  await press('return-rig');
  await until('a.screens().live.field?.inspectedId==='+JSON.stringify(id));
  await until("$('.hf-info')?.textContent.includes('Step 1/3')");
  await snap('returned');
  await press('remember-rig');
  await press('tab-now');
  await until("!!$('.voyage[data-tab=now]') && !$('[data-k=return-rig]')");
  assert.equal((await production()).production.progress,0);
  assert.equal((await production()).production.online,false);
  assert.equal(await read('a.txq.active.length'),0);
  assert.deepEqual(browser.problems,[]);
  console.log('Correct extractor after restart, fresh first step, no automatic order, return cleared.');
},{blockTime:'100ms',shortDays:true});
