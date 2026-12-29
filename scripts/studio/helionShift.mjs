/** A player's path from the last refining step to a second landing.
 * Production DOM, no private keys, no RPC, local orders intercepted. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';
import {installLife} from './lifeFixture.mjs';
import {installShift} from './shiftFixture.mjs';

const shots=process.env.STUDIO_SHIFT_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
async function run(site,w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,init:'('+offline+')();',
    flags:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=code=>b.evaluate(`(()=>{const $=s=>document.querySelector(s),x=window.__structs,f=window.fixture,v=x?.screens().live;return (${code})})()`);
  const wait=async code=>{
    for(let i=0;i<100;i++){const val=await read(code); if(val)return val; await sleep(90);}
    throw Error('Waiting for '+code+'\n'+await read('document.body.textContent.slice(-900)')+'\n'+b.problems.join('\n'));
  };
  const tap=async key=>{
    const selector=JSON.stringify('[data-k="'+key+'"]');
    await wait('$('+selector+') && !$('+selector+').disabled');
    await read('$('+selector+').click()');
    await sleep(200);
  };
  const shot=async id=>{
    await sleep(280);
    if (shots) writeFileSync(shots+'/shift-'+id+'-'+w+'.jpg',await b.shot('jpeg',90));
    assert.deepEqual(await read(`[...document.querySelectorAll('.voyage :is(.hl-text,.hl-choice,.vy-head button,.hl-row,.hc-card,.supply-view)')].filter(el=>{
      const r=el.getBoundingClientRect();return r.width && (r.right>innerWidth+1||r.x< -1)
    }).map(el=>el.textContent)`),[]);
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); (${installLife})(); (${installShift})()`);
    await wait("$('.voyage[data-mode=command] .hl-dock')?.textContent.includes('200 W short')");
    await shot('blockade');
    await tap('/support');
    await wait("$('.supply-view')?.textContent.includes('200 W short')");
    assert.match(await read("$('.hl-drawer').textContent"),/5\/6[\s\S]*Lookout[\s\S]*13 shield/i);
    await shot('shortage');
    await tap('power-crew');
    await wait("!!$('.hc-crew')");
    await tap('crew-Coverage');
    await shot('crew');
    await tap('Back');
    await wait("!!$('.supply-view') && !$('.hc-crew')");
    await tap('Close');
    await tap('Reports');
    await tap('5-15');
    await wait("v.focus==='5-15'");
    await read("v.world.restoreBearing([.35,.13,1.12])");
    await tap('tab-guild');
    await tap('Greybox');
    await wait("v.focus==='5-15' && v.world.bearing()[0]===.35");
    await tap('/support');
    await tap('power-grid');
    await wait("!!$('.trade-station') && location.pathname.endsWith('/live') && v.focus==='5-15'");
    await tap('Back');
    await wait("!!$('.supply-view') && !$('.trade-station') && v.world.bearing()[0]===.35");
    await tap('power-grid');
    await tap('trade-detail');
    await wait("location.pathname.endsWith('/economy/power/5-15') && !$('.voyage')");
    assert.equal(await read("$('.brand').getAttribute('href')"),'/live');
    // A current player read can arrive before the home and its occupants.
    // Neither a missing planet nor an unread occupied pad retires the view.
    await read(`(()=>{
      const p=f.p;
      p.steps.get('5-15').attempt='99';
      f.colony={planet:p.planet,structs:p.structs};
      p.planet=null;
      p.structs=new Map([...p.structs].filter(([,s])=>s.locationId===p.fleetId));
      $('.brand').click();
    })()`);
    await wait("v.active && !!$('.voyage[data-tab=now][data-report=sync]')");
    await read("(f.p.planet=f.colony.planet,f.p.structs=new Map(f.colony.structs),f.p.structs.delete('5-15'),f.touch())");
    await wait("!!$('.voyage[data-tab=now][data-report=orbit]')");
    assert.equal(await read("!!v.focus || !!$('[data-k=Greybox]')"),false);
    if (w===320) await tap('tab-guild');
    await read("(f.p.structs=f.colony.structs,f.touch())");
    if (w===320) {
      // A deliberate change of view wins. The shortcut is still available.
      await wait("!!$('[data-k=Greybox]')");
      assert.ok(await read("v.tab==='guild' && !v.focus"));
      await tap('Greybox');
    }
    await wait("v.active && v.focus==='5-15' && v.world.bearing()[0]===.35");
    assert.equal(await read('f.orders.length'),0);
    await shot('returned');
    await read('shiftChapter(2)');
    await tap('tab-now');
    await tap('last-vein');
    await wait("!!$('[data-k=explore]')");
    await tap('explore');
    await wait("!!$('.confirm-back')");
    assert.match(await read("$('.confirm-back').textContent"),/Greybox \(5\/6\)[\s\S]*2 stored ore/);
    await read("$('.confirm-back button.ghost').click()");
    await tap('tab-now');
    await read('shiftChapter(3)');
    await wait("$('.hl-dock')?.textContent.includes('Refine the cargo')");
    await shot('landfall');
    await tap('/command/home');
    await wait("v.field?.phase==='browse' && v.field.yard==='planet' && !!$('[data-k^=\"pin-2-240:\"]')");
    assert.equal(await read('f.orders.length'),0,'inspecting the shore must never order a build or arm a ship');
    await tap('tab-now');
    await tap('/command/refine');
    await wait("$('.hf-hud')?.textContent.includes('Place Greybox')");
    await tap('layer-land');
    await tap('pin-2-240:land:0');
    await wait("!!$('[data-k=commit-build]') && $('.hf-hud')?.textContent.includes('Build Greybox')");
    await shot('opening');
    await read("x.navigate('/live/1-340/5-4')");
    await wait("v.active && v.focus==='5-4' && v.tab==='fleet'");
    await read("x.navigate('/live/1-340/5-15')");
    await wait("v.active && !v.focus && v.tab==='now'");
    // The colony can arrive in the reader before the bridge knows its pads.
    // A premature tap used to open a fleet yard with no empty command slot.
    await read("(f.p.planet=null, f.touch())");
    await wait("!!$('[data-k=play-build]')?.disabled");
    await read("$('[data-k=play-build]').click()");
    assert.ok(await read("!v.station && !v.field"));
    await read("shiftChapter(0)");
    await tap('play-build');
    await wait("!!$('[data-k^=\"pin-2-80:\"]')");
    assert.equal(await read('f.orders.length'),0);
    // Both machines are idle and one step away from a payout. The reading
    // supports either one now, but does not promise capacity for both.
    await read('shiftChapter(5)');
    await tap('tab-now');
    await wait("!!$('[data-k=compare-shifts]')");
    assert.match(await read("$('[data-k=compare-shifts]').textContent"),/350 W short for both/i);
    assert.equal(await read("!!$('[data-k^=\"step-\"]')"),false,'Choose the machine before starting it');
    const story=await read('v.reportUnit');
    assert.ok(['5-14','5-15'].includes(story));
    await shot('story');
    await tap('compare-shifts');
    await wait("v.field?.inspectedId==='"+story+"' && !!$('.hf-choice')");
    assert.equal(await read('f.orders.length'),0);
    await tap('tab-home');
    await tap('layer-land');
    await wait("$('.hf-info')?.textContent.includes('Mine or refine first?')");
    assert.match(await read("$('.hf-info').innerText"),/650 W free.*350 W more.*Reset in/i);
    await shot('either');
    await tap('pin-5-14');
    await wait("!!$('[data-k=compare-rig]')");
    assert.match(await read("$('.hf-info').innerText"),/2\/3 · 1 step to ore[\s\S]*Leaves 150 W · Greybox 350 W short/);
    assert.match(await read("$('[data-k=compare-rig]').innerText"),/Greybox[\s\S]*5\/6 · 1 step to Alpha/);
    await shot('miner');
    assert.ok(await read(`(()=>{
      const frame=$('.hf-hud').getBoundingClientRect(),info=$('.hf-info').getBoundingClientRect();
      return [...document.querySelectorAll('.hf-bar .hf-key')].every(el=>{
        const r=el.getBoundingClientRect();
        return r.right<=frame.right && r.bottom<=frame.bottom && (r.left>=info.right || r.top>=info.bottom);
      });
    })()`),'Keep shift actions clear of the power comparison');
    await tap('compare-rig');
    await wait("v.field?.inspectedId==='5-15' && !!$('.hf-choice')");
    assert.match(await read("$('.hf-info').innerText"),/5\/6 · 1 step to Alpha[\s\S]*Lasersword 350 W short/);
    await tap('rig-support');
    await wait("!!$('[data-k=supply-mine]')");
    assert.match(await read("$('.supply-panel').innerText"),/150 W left after startup[\s\S]*Running both at once takes 350 W more/i);
    await shot('supply');
    await read("(f.p.retainedSteps=new Set(['5-14']),f.touch())");
    await wait("!$('[data-k=supply-mine]') && !$('.supply-panel').innerText.includes('Running both')");
    // A fresh report places the extractor offshore. Follow the machine
    // across layers instead of picking whatever occupies its former pad.
    await read(`(()=>{
      const p=f.p;
      p.retainedSteps.clear();
      p.planet.Planet.land[0]=''; p.planet.Planet.water[0]='5-14';
      p.structs.get('5-14').ambit='water';
      f.touch();
    })()`);
    await tap('supply-mine');
    await wait("v.field?.inspectedId==='5-14' && !!$('.hf-choice') && /Water/i.test($('.hf-info small').innerText)");
    await read("(f.p.connectionCapacity=800000n,f.touch())");
    await wait("!$('[data-k=compare-rig]') && !$('.hf-choice') && !!$('[data-k=order-step]')");
    await read("(f.p.connectionCapacity=450000n,f.touch())");
    await tap('compare-rig');
    await wait("v.field?.inspectedId==='5-15' && !!$('.hf-choice') && /Land/i.test($('.hf-info small').innerText)");
    assert.equal(await read('f.orders.length'),0,'Inspection and comparison are read-only');
    await tap('order-step');
    await wait("f.orders.length===1 && !$('.hf-choice')");
    assert.deepEqual(await read('f.orders.flatMap(j=>j.msgs.map(m=>[m.typeUrl,m.value.structId]))'),
      [['/structs.structs.MsgStructActivate','5-15']]);
    assert.equal(await read("f.p.steps.get('5-15').progress"),5,'Starting a shift is not a credit');
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · visitor, 200 W, crew, Greybox return, departure, second landing, compare shifts and choose the refinery');
  } finally {await b.close();}
}
const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  for (const view of [[1360,820,false],[390,844,true],[320,568,true]]) await run(site,...view);
} finally {await site.close();}
