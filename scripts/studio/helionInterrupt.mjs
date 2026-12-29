/** Lock the phone or drop the connection with a target in sight.
 * No keys, writes or external reads. In particular the fixture keeps the
 * target unchanged so a new lock must be the player's decision. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';
import {installLife} from './lifeFixture.mjs';
import {installShift} from './shiftFixture.mjs';

const shots=process.env.STUDIO_INTERRUPT_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
async function run(site,w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,init:'('+offline+')();',
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=expr=>b.evaluate(`(()=>{const $=s=>document.querySelector(s),x=window.__structs,
    f=window.fixture,v=x?.screens().live;return (${expr})})()`);
  const wait=async expr=>{
    for(let i=0;i<120;i++) {
      assert.deepEqual(b.problems,[]);
      if (await read(expr)) return;
      await sleep(75);
    }
    throw Error(expr+'\n'+await read('document.body.innerText.slice(-800)'));
  };
  const shot=async id=>{
    if (shots) writeFileSync(shots+'/interrupt-'+id+'-'+w+'.jpg',await b.shot('jpeg',92));
  };
  const tap=async key=>{
    const select=`$('[data-k="${key}"]')`;
    await wait(select+' && !'+select+'.disabled');
    await read(select+'.click()');
  };
  const drop=()=>read("x.live.setState('down')");
  const resume=()=>read("(x.live.setState('live'),f.touch())");
  const retained=[];
  const testLock=async(mode,id)=>{
    const fire=mode==='list'?'review-fire':'commit-fire';
    const button=`$('[data-k="${fire}"]')`;
    const lock=mode==='list'?'lock':'pin-'+id;
    const scan='(v.station || v.field.reader || v.field).arena';
    await tap(lock);
    await wait(button+' && !'+button+'.disabled');
    // A brief lock can leave the socket connected. The previous press
    // might release immediately on waking, before the HUD can redraw.
    assert.equal(await read(`(()=>{
      const trigger=${button};
      f.beforeSleep=${scan};
      Object.defineProperty(document,'hidden',{value:true,configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
      if (!trigger.disabled) return false;
      trigger.click();
      return x.live.state==='live' && !v.firing && !v.pending;
    })()`),true,mode+' must retire Fire synchronously across a short phone lock');
    await wait(`${scan} && ${scan}!==f.beforeSleep && !!$('[data-k="${lock}"]') && !${button}`);
    assert.ok(await read("!$('.hl-pin[data-state=locked]') && !f.orders.length"));
    await tap(lock);
    await wait(button+' && !'+button+'.disabled');
    assert.equal(await read(`(()=>{
      const trigger=${button};
      x.live.setState('down');
      // A mouse or touch can release before the first disconnected frame.
      trigger.click();
      return trigger.disabled && !v.firing && !v.pending;
    })()`),true,'signal loss must disarm the old trigger synchronously');
    await wait("$('[data-k=notice]')?.textContent.includes('Refresh')");
    await shot(mode+'-down');
    assert.match(await read("$('.hl-dock').innerText"),/signal lost/i);
    assert.doesNotMatch(await read("$('.hl-dock').innerText"),/Build a ship|Recall|Scan again|Check your fleet position/i);
    if (await read('!!'+button+" || !!$('.hl-pin[data-state=locked]')")) retained.push(mode+' offline');
    await resume();
    await wait("!$('[data-k=notice]')?.textContent.includes('Refresh')");
    await wait(`!!$('[data-k="${lock}"]')`);
    await shot(mode+'-back');
    if (await read('!!'+button)) retained.push(mode+' restored');
    else {
      await tap(lock);
      await wait(button+' && !'+button+'.disabled');
    }
    if (mode==='home') {
      // Interrupt the final fleet check after Fire. Recover the connection
      // before that check completes, with no changes to either combatant.
      await read(`(()=>{
        const read=window.fetch;
        window.fetch=async (r,o)=>{
          if (new URL(r.url || r,location.href).pathname==='/structs/planet/2-80') {
            window.fetch=read;
            await new Promise(resolve=>f.resumeRead=resolve);
          }
          return read(r,o);
        };
      })()`);
      await tap(fire);
      await wait('v.firing && !!f.resumeRead');
      await read("(x.live.setState('down'),x.live.setState('live'),f.touch(),f.resumeRead())");
      await wait("!v.pending && !!$('[data-k=pin-5-90]') && !$('[data-k=commit-fire]')");
    }
    assert.equal(await read('f.orders.length'),0);
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); (${installLife})(); (${installShift})()`);
    await wait("$('.voyage[data-mode=command] .hl-dock')?.textContent.includes('200 W short')");
    await tap('/support');
    await wait("$('.supply-view')?.textContent.includes('200 W short')");
    // The rest of the colony can be current while the station alone is
    // unavailable. Never suggest switching off a weapon on that evidence.
    await read('(f.p.gridPending=true,f.touch())');
    await wait("!!$('.supply-view[data-stale]') && !$('[data-k=load-5-19]')");
    assert.equal(await read('x.live.state'),'live');
    assert.equal(await read("!!$('.supply-track') || !!$('[data-k=power-grid]')"),false);
    await read('(f.p.gridPending=false,f.touch())');
    await wait("!!$('[data-k=load-5-19]')");
    await drop();
    await wait("!!$('.supply-view[data-stale]') && !$('[data-k=load-5-19]')");
    assert.match(await read("$('.supply-panel').innerText"),/Last report · Greybox · 5\/6 · 200 W short/);
    assert.equal(await read("!!$('.supply-track') || !!$('[data-k=power-grid]')"),false);
    await shot('power-down');
    await tap('power-retry');
    await read("x.live.setState('live')");
    assert.equal(await read("!!$('[data-k=load-5-19]')"),false,'the restored connection precedes the new grid report');
    await read('f.touch()');
    await wait("$('.supply-view:not([data-stale])')?.textContent.includes('200 W short')");
    assert.match(await read("$('.supply-panel').textContent"),/5\/6[\s\S]*Lookout[\s\S]*13 shield/);
    await tap('load-5-19');
    await wait("!!$('[data-k=commit-off]')");
    await drop();
    await wait("!!$('[data-k=commit-off]:disabled')");
    await resume();
    await wait("!!$('[data-k=commit-off]:enabled')");
    assert.ok(await read("f.p.structs.get('5-19').online && !f.orders.length"));
    // A replacement of the same type and in the very same position is
    // a new decision. It must not inherit the old machine's switch.
    await drop();
    await wait("!!$('[data-k=commit-off]:disabled')");
    await read(`(()=>{
      const p=f.p, site=p.structs.get('5-19');
      p.structs.delete(site.id);
      p.structs.set('5-219',{...site,id:'5-219'});
      p.planet.Planet.land[site.slot]='5-219';
    })()`);
    await resume();
    await wait("v.field?.phase==='browse' && !!$('[data-k=pin-5-219]')");
    assert.ok(await read("!$('[data-k=commit-off]') && !f.orders.length"));
    await read("f.p.planet.Planet.land[f.p.structs.get('5-219').slot]='5-19'");
    await read("f.p.structs.delete('5-219')");
    await tap('tab-now');
    // A fleet can arrive between weighing up departure and committing to it.
    // The old approval must not abandon an occupied world.
    await read('shiftChapter(2)');
    await tap('last-vein');
    await tap('explore');
    await wait("!!$('.confirm-back button.danger')");
    await read('sceneLife.arrive()');
    await wait("v.world.alert");
    await read("$('.confirm-back button.danger')?.click()");
    await wait("!v.pending && !$('.confirm-back')");
    assert.ok(await read("v.world.alert && !f.orders.length && f.p.planetId==='2-80'"));
    await tap('tab-now');
    await tap('play-battle');
    await testLock('home','5-90');
    await tap('tab-now');
    await tap('Bridge menu');
    await tap('list-battle');
    await testLock('list','5-90');
    await tap('tab-now');
    await read('f.away()');
    await wait("v.p.fleet.status==='away'");
    // A real dynamic import always yields. A lock before the first
    // asset resolves must not deliver us to orbit after waking.
    assert.ok(await read(`(async()=>{
      const trip=v.engage();
      Object.defineProperty(document,'hidden',{value:true,configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
      await trip;
      return !v.field && !v.deployment && !f.orders.length;
    })()`),'an interrupted first approach stays on the bridge');
    await tap('play-raid');
    await wait("!!$('.voyage[data-field=raid] .hr-strip')");
    await tap('pin-5-4');
    await wait("v.field?.source==='5-4' && !!v.field.weapon");
    await testLock('raid','5-89');
    assert.deepEqual(retained,[],'old aim survived interrupted contact');
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · restored 5/6, 13 shield, replaced Lookout, interrupted departure, fresh aim after phone lock and disconnect in home, Tactics and raid');
  } finally {await b.close();}
}
const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  for (const view of [[1360,820,false],[390,844,true],[320,568,true]]) await run(site,...view);
} finally {await site.close();}
