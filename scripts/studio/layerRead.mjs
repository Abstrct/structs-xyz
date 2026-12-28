/** Capture the actual field with the same flagship and a legal local escort
 * on each layer. Run with node --import tsx scripts/studio/layerRead.mjs. */
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';
import {AMBITS,AMBIT_NAME,canTargetAmbit,typeOf} from '../../src/data/catalogue.ts';

const dir=resolve('studio/reports/layers');
mkdirSync(dir,{recursive:true});
const escort={space:4,air:7,land:9,water:11};
const targets=AMBITS.map(a=>({
  id:a,name:AMBIT_NAME[a],guard:typeOf(escort[a]).defaultCosmeticName,
  sam:canTargetAmbit(typeOf(10),'primaryWeapon','land',a),
  sub:canTargetAmbit(typeOf(13),'primaryWeapon','water',a),
}));
if (process.env.STUDIO_URL) throw Error('Use an isolated local build for this test.');
const site=await serveSite();
async function capture(w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,reducedMotion:true,init:'('+offline+')();',
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=expr=>b.evaluate(`(()=>{const $=s=>document.querySelector(s),x=window.__structs,f=window.fixture;return (${expr})})()`);
  const wait=async expr=>{
    for (let i=0;i<130;i++) {if(await read(expr))return;await sleep(90);}
    throw Error(expr+' · '+await read('document.body.innerText.slice(-360)'));
  };
  const tap=async id=>{
    const el="$('[data-k="+id+"]')";
    await wait(el+' && !'+el+'.disabled');
    await read(el+'.click()');
    await sleep(180);
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)});(${installTactics})();window.__structs.navigate('/live')`);
    await wait("!!$('.voyage[data-mode=command]')");
    for (const {id:a,name} of targets) {
      const id=escort[a];
      await read(`(()=>{
        const {p,unit,touch}=f;
        for (const s of p.structs.values()) if (s.typeId!==1) p.structs.delete(s.id);
        for (const layer of ['space','air','land','water']) p.fleet[layer].fill('');
        p.structs.get('5-1').ambit='${a}';
        unit(${id},{online:true,ambit:'${a}',slot:0,materialized:true,status:7,protectedStructIndex:0});
        touch();
      })()`);
      await tap('tab-fleet');
      await tap('layer-'+a);
      await wait("$('[data-k=layer-"+a+"]')?.getAttribute('aria-pressed')==='true'");
      await tap('pin-5-'+id);
      await tap('order-guard');
      // Both modes have a clickable Spearpoint. Wait for the guard preview
      // to replace the earlier Inspect action on a slow renderer.
      await wait("$('.hf-info')?.textContent.includes('Choose an ally') && $('[data-k=pin-5-1]')?.dataset.state==='ready'");
      await tap('pin-5-1');
      await wait("!!$('[data-k=commit-defend]') && !$('#boot')");
      await sleep(560);
      assert.equal(await read("x.screens().live.world.horizon || 'space'"),a,'formation horizon');
      for (const n of [1,id]) assert.equal(await read("$('[data-k=pin-5-"+n+"]').dataset.ambit"),a);
      assert.ok(await read("$('.hf-info').textContent.includes('Can intercept in "+name+"')"));
      assert.equal(await read('f.orders.length'),0);
      writeFileSync(resolve(dir,a+'-'+w+'.jpg'),await b.shot('jpeg',91));
      await tap('tab-now');
      await wait("!x.screens().live.field && !!$('.hl-dock')");
    }
    assert.deepEqual(b.problems,[]);
    console.log(w+' · four layers, same-layer interception, no orders');
  } finally {await b.close();}
}
try {
  await capture(960,640,false);
  await capture(390,844,true);
} finally {await site.close();}
const out=resolve(dir,'index.html');
const html=readFileSync(new URL('./layerRead.html',import.meta.url),'utf8');
writeFileSync(out,html.replace('/*TARGETS*/[]',()=>JSON.stringify(targets)));
console.log(pathToFileURL(out).href);
