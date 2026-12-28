/* Play by clicking the scene, including a real raycast on desktop and touch.
 * The fixture has no signing key, no proof workers, and captures every order. */
import {strict as assert} from 'node:assert';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';

const shots=process.env.STUDIO_FIELD_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});

// Find a point on the mesh near its projected label, outside all DOM controls.
// This probes the actual view. Selection still goes through mouse/touch events.
function meshPoint(id) {
  const world=window.__structs.screens().live.world;
  if (!world.pins.some(pin=>pin.id===id)) return;
  const p=world.project(id);
  const stage=document.querySelector('.voyage .hl-world');
  if (!stage) return;
  for (const dy of [-19,-10,-29,-40,-56,-77,-4,-99,-125,0,15,45]) {
    for (const dx of [0,-10,10,-22,22,-35,35,-54,54]) {
      const x=Math.round(p.x+dx),y=Math.round(p.y+dy);
      if (document.elementFromPoint(x,y)===stage && world.pick(x,y)===id) return {x,y};
    }
  }
}

async function run(site,w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,reducedMotion:mobile,
    init:'('+offline+')();localStorage.setItem("structs.muted","1");',
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=code=>b.evaluate(`(()=>{const $=s=>document.querySelector(s), f=window.fixture; return (${code})})()`);
  const wait=async code=>{
    for(let i=0;i<100;i++) {
      const result=await read(code);
      if (result) return result;
      await sleep(80);
    }
    throw Error('Waiting for '+code);
  };
  const patch=code=>read('(()=>{'+code+';f.touch()})()');
  const press=async point=>{
    if (mobile) {
      await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else {
      await b.send('Input.dispatchMouseEvent',{...point,type:'mouseMoved'});
      for (const type of ['mousePressed','mouseReleased'])
        await b.send('Input.dispatchMouseEvent',{...point,type,button:'left',clickCount:1});
    }
    await sleep(170);
  };
  const click=async sel=>press(await wait(`(()=>{const el=$('${sel}'); if (!el || el.disabled) return;
    el.scrollIntoView({block:'nearest',inline:'nearest'});
    const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
    return r.width && r.height && el.contains(document.elementFromPoint(x,y)) && {x,y}})()`));
  const tap=key=>click('[data-k="'+key+'"]');
  const useMeshes=!mobile || w===390;
  const pick=async id=>{
    if (!useMeshes) return tap('pin-'+id);
    await press(await wait(`(${meshPoint})('${id}')`));
  };
  let sent=0;
  const check=async ()=>{
    assert.equal(await read('location.pathname'),'/live','left live play');
    assert.equal(await read("!!$('.confirm-back')"),false,'unexpected confirmation during field play');
    assert.equal(await read('f.orders.length'),sent,'selection or a stale command sent an order');
  };
  const frame=async id=>{
    await sleep(420);
    if (shots) writeFileSync(shots+'/field-'+id+'-'+w+'.jpg',await b.shot('jpeg',91));
    await check();
    const clipped=await read(`[...document.querySelectorAll('.voyage :is(.hl-pin,nav button,[data-k^=commit-],[data-k^=order-])')].filter(el=>{
      const r=el.getBoundingClientRect();
      return r.width && (r.right>innerWidth+1 || r.left< -1 || r.top< -1 || r.bottom>innerHeight+1);
    }).map(el=>el.dataset.k)`);
    assert.deepEqual(clipped,[],w+' '+id+' outside viewport: '+clipped.join(', '));
  };
  const verify=async (kind,name,expected)=>{
    await check();
    await tap('commit-'+kind);
    assert.equal(await read("!!$('.confirm-back')"),false,kind+' should take one tap');
    await wait('f.orders.length>='+String(++sent));
    await check();
    const job=await read('f.orders.at(-1)');
    assert.equal(job.account,0);
    assert.equal(job.playerId,'1-340');
    assert.equal(job.review.kind,'operation');
    assert.equal(job.review.order.kind,kind);
    assert.equal(job.msgs.length,1);
    assert.equal(job.msgs[0].typeUrl,'/structs.structs.Msg'+name);
    for (const [key,value] of Object.entries(expected)) assert.deepEqual(job.msgs[0].value[key],value,key);
    if (kind==='build') {
      await wait(`$('[data-k="pin-2-80:land:0"]')?.title.includes('Lasersword · Starting')`);
      assert.equal(await read("!!$('[data-k=commit-build]')"),false,'pad no longer accepts a second order');
      await frame('starting');
    }
    await patch('f.clear()');
    await sleep(450);
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); window.__structs.navigate('/live')`);
    await wait("!!$('.voyage[data-mode=command] [data-k=tab-home]')");
    if (!mobile) await b.evaluate("window.__structs.engine.setQuality('high')");
    await tap('tab-home');
    await wait(`!!$('[data-k="pin-2-80:land:0"]')`);
    await frame('planet');
    await pick('2-80:land:0');
    await wait("!!$('[data-k=plan-14]')");
    await frame('choices');
    await tap('plan-14');
    await frame('preview');
    if (!mobile) {
      const optics=await read(`(()=>{const e=window.__structs.engine, s=window.__structs.screens().live;
        return {software:e.soft,compact:e.compact,msaa:e.sceneTarget.samples,focus:s.focalDepth,
          lens:e.sceneTarget.resolveDepthBuffer && e.focusPass?.uniforms.uRadius.value>0,
          mirror:s.world.bay.mirror?.sea.material.uniforms.reflectionGain.value===1}})()`);
      console.log('Preview optics',optics);
      assert.ok(optics.focus>0);
      if (!optics.compact) assert.ok(optics.lens,'the selection should focus the lens');
      if (!optics.software && optics.msaa) assert.ok(optics.mirror,'the water should have a reflection map');
    }
    await tap('field-back');
    await wait("!!$('[data-k=plan-14]') && !$('[data-k=commit-build]')");
    await check();
    await tap('plan-14');
    await verify('build','StructBuildInitiate',{playerId:'1-340',structTypeId:14,operatingAmbit:'land',slot:0});

    await tap('tab-fleet');
    await wait("!!$('[data-k=pin-5-4]')");
    await frame('fleet');
    await pick('5-4');
    await frame('escort');
    await tap('order-guard');
    await frame('guard');
    await pick('5-1');
    await frame('guarded');
    assert.match(await read("$('.hf-info').textContent"),/Can intercept in Space.*Counters Space, Air/);
    await verify('defend','StructDefenseSet',{defenderStructId:'5-4',protectedStructId:'5-1'});

    await patch("f.p.structs.get('5-1').defenders=['5-4']");
    await wait("!!$('[data-k=pin-5-1]')");
    await pick('5-1');
    await tap('order-move');
    await wait(`!!$('[data-k="pin-9-123:air:command"]')`);
    const air=id=>read("window.__structs.screens().live.world.pool.get('"+id+"')?.air");
    for (const layer of ['water','land']) {
      const id='9-123:'+layer+':command';
      await pick(id);
      await frame('move-'+layer);
      assert.equal(await air(id),false,'grounded preview must have no jets');
      assert.equal(await air('5-1'),true,'the real ship has not moved');
      assert.match(await read("$('.hf-info').textContent"),/Interceptors 1 → 0/);
      assert.equal(await read("$('[data-k=pin-5-1]').dataset.ambit"),'space');
    }
    await pick('9-123:air:command');
    await frame('move');
    assert.equal(await air('9-123:air:command'),true);
    await verify('move','StructMove',{structId:'5-1',locationType:'fleet',ambit:'air',slot:0});

    const target=async ()=>{
      await tap('tab-fleet');
      await wait("!!$('[data-k=pin-5-1]')");
      await sleep(420);
      await pick('5-1');
      await tap('order-attack');
      await wait("!!$('[data-k=pin-5-90]')");
      await sleep(420);
      await pick('5-90');
      await wait("!!$('[data-k=commit-fire]')");
    };
    await target();
    await frame('attack');
    await verify('fire','StructAttack',{operatingStructId:'5-1',targetStructId:['5-90'],weaponSystem:'primaryWeapon'});

    // Change the remote hull without telling the HUD. The fresh scan on Fire
    // must reject the old lock. An occupied pad must never relocate a build.
    await tap('tab-home');
    await target();
    await read("f.foes.get('5-90').health--");
    await tap('commit-fire');
    await wait("!window.__structs.screens().live.pending && !$('[data-k=commit-fire]') && !!$('[data-k=pin-5-90]')");
    await check();
    await tap('tab-home');
    await tap('pin-2-80:land:0');
    await tap('plan-14');
    await wait("!!$('[data-k=commit-build]:enabled')");
    await patch("f.unit(18,{ambit:'land',slot:0,status:3,materialized:true})");
    await wait("!$('[data-k=commit-build]:enabled')");
    await frame('occupied');
    assert.equal(sent,4);
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · '+(useMeshes?'3D picking':'pin picking')+', build, guard, move, attack, cancel and changed world passed');
  } catch(error) {
    if (shots) writeFileSync(shots+'/field-error-'+w+'.jpg',await b.shot('jpeg',91));
    console.error(w+' × '+h,await read('document.body.innerText.slice(-800)'),b.problems);
    throw error;
  } finally {await b.close();}
}

const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  for (const view of [[1360,820,false],[390,844,true],[844,390,true],[320,568,true]]) await run(site,...view);
} finally {await site.close();}
