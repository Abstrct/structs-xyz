/* Helion's live bridge, played with a local commander and captured messages.
 * Both the network and transaction queue are isolated from the real game. */
import {strict as assert} from 'node:assert';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';

import {installTactics} from './bridgeFixture.mjs';
const shots=process.env.STUDIO_OPERATION_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
async function run(site,w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,reducedMotion:mobile,
    init:'('+offline+')();localStorage.setItem("structs.muted","1");',
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=code=>b.evaluate(`(()=>{const $=s=>document.querySelector(s), x=window.__structs, f=window.fixture; return (${code})})()`);
  const wait=async code=>{
    for(let i=0;i<100;i++){const v=await read(code); if(v)return v; await sleep(80);}
    throw Error('Waiting for '+code+'\n'+await read('document.body.innerText.slice(0,700)')+'\n'+b.problems.join('\n'));
  };
  const patch=code=>read('(()=>{'+code+';f.touch()})()');
  const click=async sel=>{
    const point=await wait(`(()=>{const el=$('${sel}'); if (!el) return; el.scrollIntoView({block:'nearest'});
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2; return el.contains(document.elementFromPoint(x,y))&&{x,y}})()`);
    if(mobile) {
      await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else for (const type of ['mousePressed','mouseReleased']) await b.send('Input.dispatchMouseEvent',{...point,type,button:'left',clickCount:1});
    await sleep(160);
  };
  const tap=key=>click('[data-k="'+key+'"]');
  let sent=0;
  const check=async ()=>{
    assert.equal(await read("!!$('.confirm-back')"),false,'unexpected confirmation during play');
    assert.equal(await read('f.orders.length'),sent,'selection or a stale command sent an order');
  };
  const frame=async id=>{
    await sleep(id==='exchange'?300:420);
    await check();
    if (shots) writeFileSync(shots+'/ho-'+id+'-'+w+'.jpg',await b.shot('jpeg',91));
    assert.ok(await read("location.pathname.endsWith('/live')"),'left live scene');
    const labels=await read("[...document.querySelectorAll('.voyage :is(.ho-summary,.ho-actions,.hl-pin)')].map(x=>x.textContent).join(' ')");
    assert.doesNotMatch(labels,/\b(?:[012459]-\d+|slot\s*\d+)\b/i,id+' shows internal identifiers');
    const clipped=await read(`[...document.querySelectorAll('.voyage :is(.ho-tap,.ho-select,.ho-summary,.vy-belt button,.hl-choice,.hl-text,.hl-head button,nav button,.hl-facts,.hl-event,.hl-pin)')].filter(el=>{const r=el.getBoundingClientRect();return r.width && (r.right>innerWidth+1||r.x< -1||r.top< -1||r.bottom>innerHeight+1)}).map(el=>el.textContent)`);
    assert.deepEqual(clipped,[],w+' '+id+' clipped '+clipped.join(','));
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(true); window.__structs.navigate('/live')`);
    await wait("!!$('.voyage[data-mode=command] [data-k=play-build]')");
    const verify=async (kind,name,expected,beforeClear)=>{
      await check();
      await tap('review-'+kind);
      assert.equal(await read("!!$('.confirm-back')"),false,kind+' should take one tap');
      await wait('f.orders.length>='+String(++sent));
      await check();
      const job=await read('f.orders.at(-1)');
      assert.equal(job.msgs.length,1);
      assert.ok(job.msgs[0].typeUrl.endsWith('.Msg'+name));
      assert.equal(job.review.kind,'operation');
      assert.equal(job.review.order.kind,kind);
      assert.equal(job.account,0); assert.equal(job.playerId,'1-340');
      for(const [k,v] of Object.entries(expected)) assert.deepEqual(job.msgs[0].value[k],v);
      await beforeClear?.();
      await patch("f.clear()");
      await sleep(400);
    };
    const select=async (key,v)=>{
      await wait(`!!$('[data-k=${key}] option[value="${v}"]')`);
      await read(`(()=>{const node=$('[data-k=${key}]'); node.value='${v}'; node.dispatchEvent(new Event('change',{bubbles:true}))})()`);
      await sleep(200);
    };
    await frame('home');
    // Lose the flagship and both escorts. A slow scan followed by a
    // failed read is not evidence that the command berth is free.
    await patch(`
      f.roster=f.p.structs; f.p.structs=new Map();
      f.p.fleet.commandStruct=f.p.fleet.space[0]=f.p.fleet.air[0]='';
      const original=window.fetch;
      window.fetch=async(r,o)=>{
        if(new URL(r.url || r,location.href).pathname==='/structs/planet/'+f.p.planetId)
          return new Promise(resolve=>{f.failScan=()=>{window.fetch=original;resolve(Response.json({}));};});
        return original(r,o);
      }`);
    await tap('Bridge menu');
    await tap('list-battle');
    const status=title=>wait(`$('.ho-summary h2')?.textContent==='${title}'`);
    const noBuild=async()=>assert.doesNotMatch(await read("$('.ho-actions').innerText"),/build|lock target|recall/i);
    await status('Scanning orbit');
    await noBuild();
    await wait('!!f.failScan');
    await read('f.failScan()');
    await status('Scan interrupted');
    await noBuild();
    await tap('rescan');
    await status('Empty flagship berth');
    assert.match(await read("$('.ho-summary').textContent"),/Lyra’s fleet in orbit/);
    await frame('empty-berth');
    await tap('build-first');
    await wait("$('[data-k=blueprint]')?.value==='1' && !!$('[data-k=review-build]:enabled')");
    await verify('build','StructBuildInitiate',{structTypeId:1},async()=>{
      await tap('play-battle');
      await status('Preparing flagship');
      await noBuild();
    });
    await patch("f.p.fleet.commandStruct='5-1'; f.unit(1,{built:false,status:1,materialized:true})");
    await tap('rescan');
    await status('Building flagship');
    await noBuild();
    assert.ok(await read("!!$('[data-k=work]') && !$('[data-k=wake]')"));
    await patch("Object.assign(f.p.structs.get('5-1'),{built:true,status:3})");
    await tap('rescan');
    await status('Flagship offline');
    await frame('flagship-offline');
    await tap('wake');
    await wait("$('[data-k=unit]')?.value==='5-1' && !!$('[data-k=review-on]:enabled')");
    // An undefended installation needs the command berth first too.
    await patch("f.p.fleet.commandStruct=''; f.p.structs.clear(); f.unit(19,{ambit:'land',status:7,online:true,materialized:true})");
    await tap('tool-guard');
    await wait("!!$('[data-k=build-first]')");
    assert.ok(await read("!$('[data-k=reinforce]')"));
    await tap('build-first');
    await wait("$('[data-k=blueprint]')?.value==='1' && $('[data-k=site]')?.value.includes(':land:')");
    // When that flagship already guards the cannon, a new escort needs
    // a Land berth. A starfighter cannot intercept for a surface ward.
    await patch(`
      f.p.fleet.commandStruct='5-1';
      f.p.structs.set('5-1',{...f.roster.get('5-1'),protectedStructIndex:19});
      f.p.structs.get('5-19').defenders=['5-1']`);
    await tap('play-defend');
    await select('unit','5-19');
    await tap('reinforce');
    await wait("$('[data-k=site]')?.value.includes(':land:') && !!$('[data-k=review-build]:enabled')");
    assert.ok(['8','9','10'].includes(await read("$('[data-k=blueprint]').value")));
    // A surviving frigate can still defend and fire without the flagship.
    await patch(`
      f.p.fleet.commandStruct=''; f.p.structs.delete('5-1'); f.p.structs.get('5-19').defenders=[];
      f.p.fleet.space[0]='5-4'; f.p.structs.set('5-4',f.roster.get('5-4'))`);
    await tap('play-defend');
    await select('unit','5-19');
    await wait("!!$('[data-k=reverse]')");
    await tap('reverse');
    await wait("$('[data-k=ward]')?.value==='5-19' && !!$('[data-k=review-defend]:enabled')");
    await tap('play-battle');
    await wait("$('[data-k=shooter]')?.value==='5-4' && !!$('[data-k=lock]:enabled')");
    await check();
    await tap('play-battle');
    await patch("f.p.structs=f.roster; f.p.fleet.commandStruct='5-1'; f.p.fleet.air[0]='5-7'; f.p.planet.Planet.land[0]=''");
    await tap('Bridge menu');
    await tap('list-build');
    await wait("!!$('[data-k=review-build]')");
    await frame('build');
    const layers=await read("[...$('[data-k=site]').options].map(o=>o.textContent)");
    assert.ok(layers.includes('Land'));
    assert.equal(layers.length,new Set(layers).size,'one open pad per layer');
    await verify('build','StructBuildInitiate',{structTypeId:14,operatingAmbit:'land',slot:0});
    await tap('group-3');
    await wait("!!$('[data-k=site]')");
    await verify('build','StructBuildInitiate',{structTypeId:3,operatingAmbit:'space',slot:1});
    await tap('play-defend');
    await frame('defend');
    await verify('defend','StructDefenseSet',{defenderStructId:'5-4',protectedStructId:'5-1'});
    await tap('tool-manage');
    await select('unit','5-7');
    await verify('on','StructActivate',{structId:'5-7'});
    await tap('play-battle');
    await wait("!!$('[data-k=lock]')");
    await tap('lock');
    await wait("!!$('[data-k=review-fire]')");
    await frame('battle');
    await verify('fire','StructAttack',{targetStructId:['5-90']});
    assert.equal(await read("document.body.innerText.includes('2 damage')"),false,'no damage on enqueue');
    await read(`(()=>{ const tx={height:x.live.height,hash:'ab'.repeat(32),time:Date.now(),
      events:[{type:'EventAttack',data:{attackerPlayerId:'1-340',attackerStructId:'5-1',
        eventAttackShotDetail:[{targetPlayerId:'1-509',targetStructId:'5-90',damage:'2'}]}}]};
      for (const cb of x.live.txL) cb(tx) })()`);
    await wait("document.body.innerText.includes('2 damage')");
    await frame('exchange');
    assert.doesNotMatch(await read("$('.voyage').innerText"),/Layer unknown/i);
    // The exchange triggers a full read. Move the local chain first,
    // then publish the changed planet, just as the live feed does. A
    // mutation of the old synthetic snapshot cannot update the pilot.
    const publish=async (change,kind)=>{
      await patch(change);
      await read(`(()=>{
        const event=${kind==='planet'?"{type:'EventPlanet',data:f.p.planet.Planet}":"{type:'EventFleet',data:f.p.fleet}"};
        const tx={height:x.live.height,hash:(event.type==='EventPlanet'?'ac':'ad').repeat(32),
          time:Date.now(),events:[event]};
        for (const cb of x.live.txL) cb(tx);
      })()`);
      await wait("x.empire.commander?.readHeight>=f.p.readHeight");
    };
    await publish('f.home(false)','planet');
    await wait("x.empire.commander.planet.Planet.locationListCount==='0'");
    // Iris leads an orbit with space for a second fleet. Matching the
    // flagship's layer would not put Vela in reach on arrival.
    await patch(`
      f.touch();
      Object.assign(x.store.fleets.get('9-518'),{locationId:'2-89',status:'away'});
      Object.assign(f.target.Planet,{locationListStart:'9-518',locationListLast:'9-518',locationListCount:'1',locationListExtra:'1'})`);
    await tap('play-raid');
    await tap('chart');
    await wait("!!$('.hl-drawer input')");
    await read("(()=>{const el=$('.hl-drawer input');el.value='2-89';el.dispatchEvent(new Event('input'))})()");
    await tap('scan-2-89');
    await wait("!!$('[data-k=review-launch]:enabled')");
    await frame('queued');
    assert.match(await read("$('.ho-actions').textContent"),/Iris leads.*adjacent fleets/);
    assert.doesNotMatch(await read("$('.ho-actions').textContent"),/ships in range/);
    // A trailing roster cannot keep naming a fleet that moved.
    await patch("f.touch(); x.store.fleets.get('9-518').locationId='2-82'");
    await tap('rescan');
    await wait("$('.ho-actions').textContent.includes('Orbit occupied')");
    assert.doesNotMatch(await read("$('.ho-actions').textContent"),/Iris/);
    await patch("f.home(false)");
    await tap('rescan');
    await wait("$('.ho-actions').textContent.includes('ships in range') && !!$('[data-k=review-launch]:enabled')");
    await frame('raid');
    assert.match(await read("$('.ho-summary').innerText"),/Vela/i);
    assert.match(await read("$('.voyage').innerText"),/Rill/i);
    await verify('launch','FleetMove',{fleetId:'9-123',destinationLocationId:'2-89'});
    await publish("f.away();f.target.Planet.locationListExtra='1'",'fleet');
    await wait("!!$('.voyage[data-field=raid]')");
    if (await read("!!$('[data-k=fight]')")) await tap('fight');
    await wait("!!$('[data-k=pin-5-89]')");
    // Both visitors fly Spearpoint. Identify the other pilot before
    // arming a weapon and keep their escort's own callsign.
    await tap('raid-visitors');
    await wait("$('[data-k=pin-5-91] > span')?.textContent==='Iris'");
    await tap('pin-5-92');
    await wait("$('.hf-info p')?.textContent.startsWith('Iris · Space')");
    assert.equal(await read("$('[data-k=pin-5-92] > span').textContent"),'Skylight');
    assert.ok(await read("!$('[data-k=commit-fire]')"));
    await frame('visitors');
    await tap('Bridge menu');
    await tap('list-battle');
    await wait("!!$('[data-k=lock]')");
    assert.match(await read("$('[data-k=target] option[value=\"5-91\"]').textContent"),/^Iris · Spearpoint/);
    await select('target','5-89');
    await tap('lock');
    await wait("!!$('[data-k=review-fire]:enabled')");
    await select('target','5-91');
    await wait("$('.ho-summary').textContent.includes('Iris') && !$('[data-k=review-fire]')");
    assert.deepEqual(await read('x.screens().live.station.picks'),[],'Inspect left a shot armed against Vela');
    await select('target','5-89');
    assert.ok(await read("!$('[data-k=review-fire]')"),'returning to Vela revived the lock');
    await tap('lock');
    await wait("!!$('[data-k=review-fire]:enabled')");
    await wait("$('[data-k=pin-5-89] > span')?.textContent==='Vela' && $('[data-k=pin-5-91] > span')?.textContent==='Iris'");
    assert.ok(await read("!!$('[data-k=review-fire] [aria-label=charge] svg')"));
    await frame('away');
    // A late shot from Lyra at home names our flagship, which is now
    // over Rill. It must not interrupt the lock on Vela.
    assert.ok(await read(`(()=>{
      const station=x.screens().live.station;
      station.received({height:x.live.height,hash:'ae'.repeat(32),time:Date.now(),
        events:[{type:'EventAttack',data:{attackerPlayerId:'1-509',attackerStructId:'5-90',
          attackerStructLocationId:'9-506',eventAttackShotDetail:[{targetPlayerId:f.p.playerId,
            targetStructId:'5-1',targetStructLocationId:f.p.fleetId,damage:'1'}]}}]});
      return !station.exchange.shot && station.picks.join()==='5-89' && !!$('[data-k=review-fire]:enabled');
    })()`),'an attack from the other orbit interrupted the raid');
    // With the flagship unchanged, its guard can stop answering. A
    // background scan must release the lock, even in the list controls.
    const rescan=online=>read(`(async()=>{
      const station=x.screens().live.station;
      f.foes.get('5-88').online=${online};
      await station.scan(true);
      return station.picks.length;
    })()`);
    assert.equal(await rescan(true),1,'unchanged defenses should preserve the lock');
    assert.equal(await rescan(false),0,'a changed escort must break the lock');
    await wait("!$('[data-k=review-fire]') && !!$('[data-k=lock]')");
    await check();
    await rescan(true);
    await tap('lock');
    await wait("!!$('[data-k=review-fire]:enabled')");
    // Keep the player’s original lock while changing the target under it.
    // Only the fresh read triggered by Fire sees the new health.
    await read("f.foes.get('5-89').health--");
    await tap('review-fire');
    await wait("!x.screens().live.pending && !$('[data-k=review-fire]') && !!$('[data-k=lock]')");
    await check();
    await tap('play-battle');
    await wait("!!$('[data-k=pin-5-1]')");
    await tap('Orders');
    await wait("$('.hl-drawer')?.textContent.toLowerCase().includes('recent orders')");
    assert.doesNotMatch(await read("$('.hl-drawer').innerText"),/\b(proofs?|blocks?|receipts?|transactions?|hashing|signing)\b/i);
    await tap('Close');
    await check();
    assert.ok(await read("location.pathname.endsWith('/live')"));
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · failed scan, lost flagship, surviving frigate, build, defend, power, fire, launch and changed target passed');
  } catch(error) {
    console.error(await read("document.body.innerText.slice(-750)"),b.problems);
    throw error;
  } finally {await b.close();}
}
const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  for(const view of [[1360,820,false],[390,844,true],[844,390,true],[320,568,true]]) await run(site,...view);
} finally {await site.close();}
