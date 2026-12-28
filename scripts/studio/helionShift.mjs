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
    await wait("location.pathname.endsWith('/economy/power/5-15') && !$('.voyage')");
    assert.equal(await read("$('.brand').getAttribute('href')"),'/live');
    await read("f.p.steps.get('5-15').attempt='99'");
    await read("$('.brand').click()");
    await wait("v.active && v.focus==='5-15' && v.world.bearing()[0]===.35");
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
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · visitor, 200 W, crew, Greybox return, changed step, departure, second landing and escort link');
  } finally {await b.close();}
}
const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  for (const view of [[1360,820,false],[390,844,true],[320,568,true]]) await run(site,...view);
} finally {await site.close();}
