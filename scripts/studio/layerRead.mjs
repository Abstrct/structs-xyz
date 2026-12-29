/** Cross every flagship layer with every escort layer, so knowing the
 * escort alone can't reveal Spearpoint's layer or whether it has cover. Run with node --import tsx scripts/studio/layerRead.mjs. */
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';
import {AMBITS,AMBIT_NAME,canTargetAmbit,guardReplies,typeOf} from '../../src/data/catalogue.ts';

const dir=resolve('studio/reports/layers');
mkdirSync(dir,{recursive:true});
const escort={space:4,air:7,land:9,water:11};
const targets=AMBITS.flatMap(a=>AMBITS.map(g=>({
  id:a===g?a:a+'-'+g,layer:a,from:g,name:AMBIT_NAME[a],guardLayer:AMBIT_NAME[g],
  guard:typeOf(escort[g]).defaultCosmeticName,block:a===g,
  replies:guardReplies(typeOf(escort[g]),g,a).map(k=>AMBIT_NAME[k]),
  sam:canTargetAmbit(typeOf(10),'primaryWeapon','land',a),
  sub:canTargetAmbit(typeOf(13),'primaryWeapon','water',a),
})));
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
    for (const {id:file,layer:a,from:g,name,block,replies} of targets) {
      const id=escort[g];
      await read(`(()=>{
        const {p,unit,touch}=f;
        for (const s of p.structs.values()) if (s.typeId!==1) p.structs.delete(s.id);
        for (const layer of ['space','air','land','water']) p.fleet[layer].fill('');
        p.structs.get('5-1').ambit='${a}';
        unit(${id},{online:true,ambit:'${g}',slot:0,materialized:true,status:7,protectedStructIndex:0});
        touch();
      })()`);
      await tap('tab-fleet');
      await tap('layer-'+g);
      await wait("$('[data-k=layer-"+g+"]')?.getAttribute('aria-pressed')==='true'");
      await tap('pin-5-'+id);
      await tap('order-guard');
      // Both modes have a clickable Spearpoint. Wait for the guard preview
      // to replace the earlier Inspect action on a slow renderer.
      await wait("$('.hf-info')?.textContent.includes('Choose an ally') && $('[data-k=pin-5-1]')?.dataset.state==='ready'");
      await tap('pin-5-1');
      await wait("!!$('[data-k=commit-defend]') && !$('#boot')");
      await sleep(560);
      const surface=[a,g].filter(s=>s==='water'||s==='land').length;
      const backdrop=block?a:surface===2?'land':surface?[a,g].includes('land')?'quay':'coast':'space';
      assert.equal(await read("x.screens().live.world.horizon || 'space'"),backdrop,'formation horizon');
      if (mobile && ['quay','coast'].includes(backdrop))
        assert.equal(await read('x.screens().live.world.art.repeat.y'),backdrop==='quay'?.64:.78,
          'frame the pier for land units, leave the inlet open for ships');
      for (const [n,layer] of [[1,a],[id,g]]) assert.equal(await read("$('[data-k=pin-5-"+n+"]').dataset.ambit"),layer);
      const order=['space','air','water','land'];
      const poses=await read("x.screens().live.world.board.slots.slice(0,2).map(p=>p.hull.position.y)");
      assert.equal(Math.sign(poses[0]-poses[1]),Math.sign(order.indexOf(a)-order.indexOf(g)),'relative altitude '+file);
      const outcome=block?'Can intercept in '+name:'Different layers. Cannot intercept';
      assert.ok(await read("$('.hf-info').textContent.includes('"+outcome+"')"));
      const line=await read("$('.hf-info p').textContent");
      assert.ok(line.includes(replies.length?'Can counter shots from '+replies.join(', '):'No counterfire'),line);
      assert.equal(await read("$('.hf-info h2').textContent.includes('Protect')"),block);
      const label=block?'Assign guard':replies.length?'Assign counterfire':'Assign anyway';
      assert.ok(await read("$('[data-k=commit-defend]').textContent.includes('"+label+"')"));
      assert.equal(await read("$('[data-k=commit-defend]').classList.contains('prime')"),block || !!replies.length,
        'only recommend spending a charge on an effective assignment');
      assert.equal(await read("$('[data-k=pin-5-1]').textContent.includes('No block')"),!block);
      assert.equal(await read('f.orders.length'),0);
      writeFileSync(resolve(dir,file+'-'+w+'.jpg'),await b.shot('jpeg',91));
      if (file==='space') {
        await read("f.p.online=false,f.touch()");
        await wait("$('.hf-info h2')?.textContent==='Grid offline' && !$('[data-k=commit-defend]')");
        assert.equal(await read("!!$('[data-k=pin-5-1]')"),false,'a powerless escort cannot show cover');
        await read("f.p.online=true,f.touch()");
        await wait("$('[data-k=pin-5-1]')?.dataset.state==='ready' && !$('[data-k=commit-defend]')");
        assert.equal(await read('f.orders.length'),0,'the old selection stays gone after power returns');
      }
      if (mobile && file==='water') {
        // Touch a visible aiming arc above the ship and outside its
        // mesh. A miss here would back out of the entire selection.
        const point=await read(`(()=>{
          const world=x.screens().live.world,icon=world.board.slots[1].icon;
          const v=icon.position.clone().set(.48,.76,0).applyMatrix4(icon.matrixWorld).project(world.camera);
          const xPos=Math.round((1+v.x)*innerWidth/2),yPos=Math.round((1-v.y)*innerHeight/2);
          if (!document.elementFromPoint(xPos,yPos).matches('.hl-world') ||
              world.pick(xPos,yPos)!=='5-1' || world.pick(xPos,yPos-75)) throw Error('Missed shield or caught empty sky');
          return {x:xPos,y:yPos};
        })()`);
        await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
        await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await wait("!$('[data-k=commit-defend]') && $('[data-k=pin-5-1]')?.dataset.state==='ready'");
        assert.equal(await read('f.orders.length'),0);
      }
      await tap('tab-now');
      await wait("!x.screens().live.field && !!$('.hl-dock')");
    }
    assert.deepEqual(b.problems,[]);
    console.log(w+' · 16 formations, four intercepts and twelve cross-layer assignments, no orders');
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
