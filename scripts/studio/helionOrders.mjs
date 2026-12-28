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
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,reducedMotion:mobile,init:'('+offline+')();',
    flags:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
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
  const frame=async id=>{
    await sleep(id==='exchange'?300:420);
    if (shots) writeFileSync(shots+'/ho-'+id+'-'+w+'.jpg',await b.shot('jpeg',91));
    assert.ok(await read("location.pathname.endsWith('/live')"),'left live scene');
    const clipped=await read(`[...document.querySelectorAll('.voyage :is(.ho-tap,.ho-select,.ho-summary,.vy-belt button,.hl-choice,.hl-text,.hl-head button,nav button,.hl-facts,.hl-event,.hl-pin)')].filter(el=>{const r=el.getBoundingClientRect();return r.width && (r.right>innerWidth+1||r.x< -1||r.top< -1||r.bottom>innerHeight+1)}).map(el=>el.textContent)`);
    assert.deepEqual(clipped,[],w+' '+id+' clipped '+clipped.join(','));
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); window.__structs.navigate('/live')`);
    await wait("!!$('.voyage[data-mode=command] [data-k=play-build]')");
    const verify=async (kind,name,expected)=>{
      const before=await read('f.orders.length');
      await tap('review-'+kind);
      await click('.confirm-back button.danger');
      await wait('f.orders.length==='+String(before+1));
      const job=await read('f.orders.at(-1)');
      assert.ok(job.msgs[0].typeUrl.endsWith('.Msg'+name));
      assert.equal(job.review.kind,'operation');
      assert.equal(job.review.order.kind,kind);
      assert.equal(job.account,0); assert.equal(job.playerId,'1-340');
      for(const [k,v] of Object.entries(expected)) assert.deepEqual(job.msgs[0].value[k],v);
      await patch("f.clear()");
      await sleep(400);
    };
    const select=async (key,v)=>{
      await wait(`!!$('[data-k=${key}] option[value="${v}"]')`);
      await read(`(()=>{const node=$('[data-k=${key}]'); node.value='${v}'; node.dispatchEvent(new Event('change',{bubbles:true}))})()`);
      await sleep(200);
    };
    await frame('home');
    await tap('Bridge menu');
    await tap('list-build');
    await wait("!!$('[data-k=review-build]')");
    await frame('build');
    await tap('review-build');
    await click('.confirm-back button.ghost');
    assert.equal(await read('f.orders.length'),0);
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
    await patch('f.home(false)');
    await tap('play-raid');
    await tap('chart');
    await wait("!!$('.hl-drawer input')");
    await read("(()=>{const el=$('.hl-drawer input');el.value='2-89';el.dispatchEvent(new Event('input'))})()");
    await tap('scan-2-89');
    await wait("!!$('[data-k=review-launch]')");
    await frame('raid');
    await verify('launch','FleetMove',{fleetId:'9-123',destinationLocationId:'2-89'});
    await patch('f.away()');
    await wait("!!$('[data-k=fight]')");
    await tap('fight');
    await wait("!!$('[data-k=pin-5-89]')");
    await tap('Bridge menu');
    await tap('list-battle');
    await wait("!!$('[data-k=lock]')");
    await select('target','5-89');
    await tap('lock');
    await wait("!!$('[data-k=review-fire]')");
    await frame('away');
    const before=await read('f.orders.length');
    await tap('review-fire');
    await patch("f.foes.get('5-89').health--");
    await click('.confirm-back button.danger');
    await sleep(500);
    assert.equal(await read('f.orders.length'),before,'refuse a changed target');
    await tap('play-battle');
    await wait("!!$('[data-k=pin-5-1]')");
    await tap('Orders');
    await wait("$('.hl-drawer')?.textContent.toLowerCase().includes('recent orders')");
    await tap('Close');
    assert.ok(await read("location.pathname.endsWith('/live')"));
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · build planet and fleet, defend, power, fire at home, launch, changed target and orders passed');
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
