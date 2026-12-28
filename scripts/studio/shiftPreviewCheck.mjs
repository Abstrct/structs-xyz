/** Verify the loopback exercise itself including its controls and network boundary. */
import {strict as assert} from 'node:assert';
import {writeFileSync,mkdirSync} from 'node:fs';
import {openBrowser,sleep} from './cdp.mjs';

const base='http://127.0.0.1:5199/';
const shots=process.env.STUDIO_SHIFT_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
for (const [w,h,mobile] of [[1360,820,false],[390,844,true]]) {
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
    for(let i=0;i<200;i++) {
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
    for (const type of ['mousePressed','mouseReleased']) await b.send('Input.dispatchMouseEvent',{...pt,type,button:'left',clickCount:1});
    await sleep(320);
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:base});
    await wait("v?.active && $('.hl-dock')?.textContent.includes('200 W short')");
    await sleep(1100);
    if (shots) writeFileSync(shots+'/trial-'+w+'.jpg',await b.shot('jpeg',92));
    await tap('[data-k="/support"]');
    await wait("$('.supply-view')?.textContent.includes('200 W short')");
    await tap('[data-k="load-5-19"]');
    assert.equal(await read('window.fixture.orders.length'),0);
    await tap('[data-k="commit-off"]');
    await wait("window.fixture.p.planet.planetAttributes.planetaryShield==='27'");
    assert.ok(await read("!window.fixture.p.structs.get('5-19').online && window.fixture.p.structsLoad===700000n"));
    await tap('#shift-preview button');
    await wait("$('.hl-dock')?.textContent.includes('Orbit clear')");
    assert.ok(await read("window.fixture.p.structs.get('5-19').online"));
    await tap('#shift-preview button');
    await wait("!!$('[data-k=last-vein]') || !!$('[data-k=explore]')");
    await tap('#shift-preview button');
    await wait("$('.hl-dock')?.textContent.includes('Refine the cargo')");
    const cargo=choice=>read("($('#shift-preview select').value='"+choice+"',$('#shift-preview select').dispatchEvent(new Event('change')))");
    await cargo(4);
    await wait("$('.hl-dock')?.textContent.includes('First cut on a new world')");
    assert.ok(await read("$('.hl-dock .hl-choice')?.textContent.includes('Plan extractor')"));
    await cargo(3);
    await wait("$('.hl-dock')?.textContent.includes('Refine the cargo')");
    await tap('[data-k="/command/refine"]');
    await tap('[data-k="layer-land"]');
    await tap('[data-k="pin-2-240:land:0"]');
    assert.equal(await read('window.fixture.orders.length'),1);
    await tap('[data-k="commit-build"]');
    await wait("window.fixture.p.planet.Planet.land[0]==='5-400'");
    assert.ok(await read("window.fixture.p.structs.get('5-400').typeId===15 && !window.fixture.p.structs.get('5-400').built"));
    await cargo(4);
    await wait("$('.hl-dock .hl-choice')?.textContent.includes('Plan extractor')");
    assert.ok(await read("window.fixture.p.ore===0 && !window.fixture.p.structs.has('5-400')"));
    await tap('#shift-preview button');
    await wait("$('.hl-dock')?.textContent.includes('200 W short')");
    assert.ok(await read("x.txq.paused && !x.pow.settings.enabled && !x.txq.jobs.length && window.fixture.orders.length===2"));
    assert.deepEqual(external,[]);
    assert.deepEqual(b.problems,[]);
    console.log(w+' · four scenes, shield loss, building, empty hold, reset and network isolation passed');
  } finally {await b.close();}
}
