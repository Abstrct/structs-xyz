/** Verify the loopback exercise itself including its controls and network boundary. */
import {strict as assert} from 'node:assert';
import {writeFileSync,mkdirSync} from 'node:fs';
import {openBrowser,sleep} from './cdp.mjs';
import {practiceSite} from './practiceSite.mjs';

const site=await practiceSite({frontier:true,dist:process.env.STUDIO_DIST || 'dist'});
const base=site.resolvedUrls.local[0];
const shots=process.env.STUDIO_FRONTIER_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
try {
  await run(1360,820,false);
  await run(390,844,true);
} finally {await site.close();}

async function run(w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:base,reducedMotion:mobile,
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const external=[];
  b.on(({method,params})=>{
    if (method!=='Network.requestWillBeSent') return;
    const {url,method:verb}=params.request;
    if (/^https?:/.test(url) && (!url.startsWith(base) || verb!=='GET')) external.push([verb,url]);
  });
  const read=expr=>b.evaluate(`(()=>{const x=window.__structs,v=x?.screens().live,$=s=>document.querySelector(s);return (${expr})})()`);
  const wait=async expr=>{
    for(let i=0;i<320;i++) {
      assert.deepEqual(b.problems,[]);
      if (await read(expr)) return;
      await sleep(100);
    }
    throw Error('Waiting for '+expr+' · '+await read('document.body.innerText.slice(-750)'));
  };
  const tap=async selector=>{
    await wait(`!!$('${selector}') && !$('${selector}').disabled`);
    await read(`$('${selector}').scrollIntoView({block:'nearest',behavior:'instant'})`);
    await sleep(80);
    const pt=await read(`(()=>{const el=$('${selector}'),r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return el.contains(document.elementFromPoint(x,y))?{x,y}:null;})()`);
    assert.ok(pt,selector+' must be reachable');
    if (mobile) {
      await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]});
      await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else for (const type of ['mousePressed','mouseReleased']) await b.send('Input.dispatchMouseEvent',{...pt,type,button:'left',clickCount:1});
    await sleep(320);
  };
  const take=async name=>{
    if (shots) writeFileSync(shots+'/frontier-'+name+'-'+w+'.jpg',await b.shot('jpeg',92));
  };
  const press=key=>tap('[data-k="'+key+'"]');
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:base});
    await wait("v?.active && !!$('[data-k=review-launch]:enabled')");
    const orders=()=>read("window.fixture.orders.length");
    await take('launch');
    await press('review-launch');
    await wait("v.field?.phase==='raid' && !!$('.hr-strip') && !$('[data-k=home-alarm]')");
    await press('pin-5-4');
    await press('pin-5-89');
    await wait("!!$('[data-k=commit-fire]:enabled') && !!$('[data-k=home-alarm]')");
    await take('alarm');
    await press('home-alarm');
    await wait("!!$('[data-k=raid-home]') && !$('[data-k=commit-fire]')");
    assert.match(await read("$('.hf-hud').textContent"),/Lyra’s fleet over Helion.*reset/);
    await take('choice');
    await press('raid-home');
    await wait("v.field?.inspectedId==='5-14' && !!$('[data-k=rejoin-raid]')");
    await take('rig');
    await press('rejoin-raid');
    await wait("!!$('.hr-strip') && !v.field.source && !v.field.targets.length");
    assert.equal(await orders(),1);
    if (!mobile) {
      await press('home-alarm');
      await press('return');
      await tap('.confirm-back .btn.ghost');
      await wait("!v.pending && !$('.confirm-back')");
      assert.equal(await orders(),1);
      await press('return');
      await tap('.confirm-back button.danger');
      await wait("document.body.classList.contains('practice-end')");
      assert.equal(await orders(),2);
    } else {
      await press('home-alarm');
      await press('raid-stay');
      // The player goes through the actual weapon and target controls.
      for (let n=0;n<8;n++) {
        if (await read("window.fixture.p.raid?.status==='waiting'")) break;
        if (!await read("v.field.source==='5-4'")) await press('pin-5-4');
        await press('pin-5-89');
        await press('commit-fire');
        await wait("!v.pending && window.fixture.orders.at(-1).status==='success' && !v.field?.stage?.beat && !v.field?.awaiting?.size && !!$('.hr-strip')");
      }
      await wait("document.body.classList.contains('practice-end')");
      assert.ok(await orders()>2);
    }
    assert.equal(await read("window.fixture.p.ore"),mobile?10:2);
    assert.ok(await read("window.fixture.p.fleet.status==='onStation' && window.fixture.p.planet.Planet.locationListStart==='9-506'"));
    await sleep(3700);
    await take('end');
    assert.ok(await read('v.world.open>.6 && v.floor>=innerHeight*.85'),'the harbor has room in the frame after return');

    // The two raid endings leave different cargo and the same visitor. A
    // fresh target lock and one press of Fire are required for every hit.
    const cargo=mobile?10:2;
    let sent=await orders(), health=6;
    const settled="!v.pending && !document.body.classList.contains('practice-busy') && !v.world.battle?.engaged && !v.world.battle?.active && !v.field?.stage?.beat";
    const checkHome=async held=>{
      assert.equal(await orders(),sent,'Only a deliberate shot may add one order');
      assert.ok(await read("x.txq.paused && !x.pow.settings.enabled && !$('.confirm-back') && location.pathname==='/live'"));
      assert.deepEqual(await read(`(()=>{
        const {p}=window.fixture, planet=p.planet.Planet;
        return [x.wallet.active.playerId,p.playerId,p.ore,p.fleet.status,p.fleet.locationId,p.fleet.commandStruct,
          planet.locationListStart,Number(planet.locationListCount),p.raid];
      })()`),['1-340','1-340',cargo,'onStation','2-80','5-1',held?'9-506':'',held?1:0,null]);
      assert.ok(await read(`[...window.fixture.p.steps.values()].every(s=>s.underRaid===${held} &&
        s.submissionBlocker==='${held?'under_raid':''}')`));
    };
    await checkHome(true);
    assert.deepEqual(await read(`(()=>{
      const foe=window.fixture.foes.get('5-90'), fleet=x.store.fleets.get(foe.locationId);
      return [foe.owner,foe.health,fleet.id,fleet.commandStruct,fleet.locationId];
    })()`),['1-509',6,'9-506','5-90','2-80']);
    await press('practice-defend');
    for (let n=0;n<6 && health>0;n++) {
      await wait(`${settled} && v.field?.phase==='attack' && v.field.inspectedId==='5-1' &&
        v.world.board.view?.kind==='attack' && !!$('[data-k=pin-5-90]') &&
        Number(v.field.reader.exchange.arena?.structs.get('5-90')?.structAttributes?.health)===${health}`);
      assert.ok(await read("!v.field.targets.length && !$('[data-k=commit-fire]')"),'An exchange cannot carry a firing lock');
      await press('pin-5-90');
      await wait("!!$('[data-k=commit-fire]:enabled')");
      assert.match(await read("$('.hf-info h2').textContent"),/Lyra’s Spearpoint/);
      assert.match(await read("$('.hf-info p').textContent"),new RegExp('^'+health+' HP'));
      await checkHome(true);
      if (!n) await take('home-aim');
      await press('commit-fire');
      const index=sent++;
      await wait(`window.fixture.orders[${index}]?.status==='success' && ${settled}`);
      const job=await read(`window.fixture.orders[${index}]`);
      assert.deepEqual([job.account,job.playerId,job.review.order.kind,job.review.order.planet],[0,'1-340','fire','2-80']);
      assert.equal(job.msgs.length,1);
      const [{typeUrl,value}]=job.msgs;
      assert.equal(typeUrl,'/structs.structs.MsgStructAttack');
      assert.deepEqual([value.operatingStructId,value.targetStructId,value.weaponSystem],['5-1',['5-90'],'primaryWeapon']);
      const hits=job.events.filter(e=>e.type==='EventAttack');
      assert.equal(hits.length,1);
      const attack=hits[0].data;
      assert.deepEqual([attack.attackerPlayerId,attack.attackerStructId,attack.eventAttackShotDetail.length],['1-340','5-1',1]);
      const [shot]=attack.eventAttackShotDetail;
      assert.deepEqual([shot.targetPlayerId,shot.targetStructId,Number(shot.targetHealthBefore)],['1-509','5-90',health]);
      const after=Number(shot.targetHealthAfter);
      assert.ok(Number.isInteger(after) && after>=0 && after<health,'A confirmed hit must damage the visiting flagship');
      health=after;
      assert.equal(await read("window.fixture.foes.get('5-90').health"),health,'The refreshed hull must agree with the hit');
      await checkHome(health>0);
    }
    assert.equal(health,0,'Lyra’s flagship must fall within six shots');
    await wait(`${settled} && $('[data-k=practice-rig]')?.offsetWidth && /Orbit clear/i.test($('#practice').innerText)`);
    assert.match(await read("$('#practice').innerText"),new RegExp(cargo+' ore safe','i'));
    await take('clear');
    await press('practice-rig');
    await wait("v.field?.inspectedId==='5-14' && /Lasersword working/i.test($('#practice').innerText)");
    assert.deepEqual(await read(`(()=>{
      const step=window.fixture.p.steps.get('5-14');
      return [step.progress,step.required,step.online,step.solvedToday];
    })()`),[2,3,true,false]);
    const rig=await read("$('.hf-info').innerText");
    assert.match(rig,/Lasersword.*Mining 3\/3/is);
    assert.doesNotMatch(rig,/hold|blocked|clear orbit|done today/i);
    await checkHome(false);
    await take('working');
    await press('practice-restart');
    await wait("!!$('[data-k=review-launch]:enabled')");
    assert.equal(await orders(),0);
    assert.deepEqual(external,[]);
    assert.deepEqual(b.problems,[]);
    assert.ok(await read("x.txq.paused && !x.pow.settings.enabled"));
    console.log(w+' · two fronts, dropped lock, rig visit, '+(mobile?'ore secured':'cancel and recall')+', home defense, mine recovery, restart and loopback-only traffic passed');
  } catch(error) {
    await take('error');
    console.error(await read("document.body.innerText.slice(-480)"));
    throw error;
  } finally {await b.close();}
}
