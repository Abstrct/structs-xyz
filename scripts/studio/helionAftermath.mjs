/** A pilot returns to a damaged refinery. The crew can keep their wounded
 * escort, inspect a build, or bring another surviving ship into the line. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';
import {installLife} from './lifeFixture.mjs';

const shots=process.env.STUDIO_AFTERMATH_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
async function run(site,w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,reducedMotion:w===320,
    init:'('+offline+')();',flags:['--mute-audio','--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=expr=>b.evaluate(`(()=>{const $=s=>document.querySelector(s),f=window.fixture,p=f?.p,
    v=window.__structs?.screens().live;return (${expr})})()`);
  const wait=async expr=>{
    for (let i=0;i<130;i++) {
      assert.deepEqual(b.problems,[]);
      const value=await read(expr);
      if (value) return value;
      await sleep(80);
    }
    throw Error(expr+' · '+await read('document.body.innerText.slice(-600)'));
  };
  const patch=changes=>read('(()=>{'+changes+';f.touch();})()');
  const tap=async key=>{
    const point=await wait(`(()=>{const node=$('[data-k="${key}"]'); if (!node || node.disabled) return;
      const r=node.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return r.width && r.height && node.contains(document.elementFromPoint(x,y)) && {x,y}})()`);
    if (mobile) {
      await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else for (const type of ['mousePressed','mouseReleased'])
      await b.send('Input.dispatchMouseEvent',{...point,type,button:'left',clickCount:1});
    await sleep(180);
  };
  const capture=async label=>{
    if (shots) writeFileSync(shots+'/aftermath-'+label+'-'+w+'.jpg',await b.shot('jpeg',92));
    assert.equal(await read('f.orders.length'),0);
    assert.doesNotMatch(await read("$('.voyage').innerText"),/\b\d+-\d+\b|\bslot\s*\d+\b/i);
    assert.deepEqual(await read(`[...document.querySelectorAll('.voyage :is(.hl-pin,.hf-key,.hf-info,.hl-pin>span)')].filter(n=>{
      const r=n.getBoundingClientRect();
      return r.width && (r.left< -1 || r.right>innerWidth+1 || r.bottom>innerHeight+1 || r.top< -1 ||
        n.scrollWidth>n.clientWidth+1);
    }).map(n=>[n.dataset.k,n.clientWidth,n.scrollWidth])`),[]);
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); (${installLife})()`);
    await patch(`
      f.unit(8,{ambit:'land',slot:0,status:7,online:true,materialized:true,health:1,protectedStructIndex:15});
      f.unit(9,{ambit:'land',slot:1,status:7,online:true,materialized:true});
      Object.assign(p.structs.get('5-15'),{health:2,defenders:['5-8']});
    `);
    const rig="$('[data-k=pin-5-15][data-state=critical]')";
    await wait(rig+"?.textContent.includes('2 HP') && v.world.damage?.smoke.visible");
    await tap('tab-home');
    await wait(rig+"?.textContent.includes('2 HP')");
    await capture('pier');
    await tap('pin-5-15');
    await wait("$('.hf-info p')?.textContent.includes('2 HP')");
    await tap('order-cover');
    await wait("$('.hf-info h2')?.textContent==='Guard wounded'");
    await wait("!!$('[data-k=cover-yard]')");
    await wait('v.world.damage.smoke.count===24');
    assert.match(await read("$('[data-k=pin-5-8]').textContent"),/1 HP.*Assigned/);
    assert.match(await read("$('[data-k=pin-5-9]').textContent"),/3 HP.*Intercept/);
    await capture('survivors');
    await tap('cover-build');
    await wait("!!$('[data-k=pin-escort-8]')");
    await tap('field-back');
    await tap('pin-5-9');
    await wait("!!$('[data-k=commit-defend]:enabled')");
    await patch("p.structs.get('5-9').health=1");
    await wait("!$('[data-k=commit-defend]') && !!$('[data-k=pin-5-9][data-state=critical]')");
    await wait('v.world.damage.smoke.count===36');
    await capture('changed');
    await tap('pin-5-9');
    await tap('commit-defend');
    await wait('f.orders.length===1');
    const [msg]=await read('f.orders[0].msgs');
    assert.equal(msg.typeUrl,'/structs.structs.MsgStructDefenseSet');
    assert.equal(msg.value.defenderStructId,'5-9');
    assert.equal(msg.value.protectedStructId,'5-15');
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · damaged refinery, posted guard, fresh escort choice after a hit');
  } finally {await b.close();}
}
const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  for (const size of [[1360,820,false],[390,844,true],[320,568,true],[844,390,true]]) await run(site,...size);
} finally {await site.close();}
