/** Close Chrome after a refinery credit. Re-open the same disposable
 * profile over a new commander reading. No workers, keys or real orders. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';
import {installLife} from './lifeFixture.mjs';
const shots=process.env.STUDIO_RIG_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});

async function run(site,w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,reducedMotion:mobile,
    init:'('+offline+')();',flags:['--mute-audio','--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=expr=>b.evaluate(`(()=>{const $=s=>document.querySelector(s),f=window.fixture,p=f?.p,
    v=window.__structs?.screens().live,step=p?.steps.get('5-15');return (${expr})})()`);
  const wait=async expr=>{
    for(let i=0;i<140;i++) {
      assert.deepEqual(b.problems,[]);
      const result=await read(expr);
      if (result) return result;
      await sleep(80);
    }
    throw Error(expr+' · '+await read('document.body.innerText.slice(-650)'));
  };
  const patch=changes=>read('(()=>{'+changes+';f.touch()})()');
  const tap=async key=>{
    const point=await wait(`(()=>{const node=$('[data-k="${key}"]'); if (!node || node.disabled) return;
      const r=node.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return r.width && node.contains(document.elementFromPoint(x,y)) && {x,y}})()`);
    if (mobile) {
      await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else for (const type of ['mousePressed','mouseReleased'])
      await b.send('Input.dispatchMouseEvent',{...point,type,button:'left',clickCount:1});
    await sleep(220);
  };
  const frozen=async label=>{
    if (shots) writeFileSync(shots+'/rig-'+label+'-'+w+'.jpg',await b.shot('jpeg',92));
    assert.equal(await read('f.orders.length'),0);
    assert.doesNotMatch(await read("$('.voyage').innerText"),/\b\d+-\d+\b|\bslot\s*\d+\b/i);
    assert.deepEqual(await read(`[...document.querySelectorAll('.voyage :is(.hf-info,.hf-key,.hl-choice)')].filter(n=>{
      const r=n.getBoundingClientRect();return r.width && (r.left< -1 || r.right>innerWidth+1 ||
        r.bottom>innerHeight+1 || r.top< -1 || n.scrollWidth>n.clientWidth+1);
      }).map(n=>n.dataset.k || n.textContent)`),[]);
  };
  const open=async(returning=false)=>{
    await b.send('Page.navigate',{url:site.base+'/command'});
    await sleep(300);
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})();
      window.fixture.p.readHeight=${returning?1030:1020}; (${installLife})();
      ${returning?'window.sceneLife.arrive();':''}`);
    await patch(`
      Object.assign(p.structs.get('5-15'),{online:false,status:3});
      Object.assign(step,{progress:5,nextStep:6,solvedToday:true,online:false,job:null,activationBlocker:'solved_today'});
      p.day.deadline=String(Math.floor(Date.now()/86400000+1)*86400);
    `);
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Emulation.setTimezoneOverride',{timezoneId:'Asia/Kathmandu'});
    await open();
    await tap('tab-home');
    await tap('layer-land');
    await tap('pin-5-15');
    await wait("$('[data-k=remember-rig]')?.textContent.includes('Remember Greybox')");
    assert.match(await read("$('.hf-info p').textContent"),/5\/6 done .*1 credit left.*05:45 local \/ 00:00 UTC/);
    await frozen('offer');
    await tap('remember-rig');
    await wait("$('[data-k=remember-rig]')?.textContent.includes('Forget Greybox')");
    await frozen('saved');
    // A browser restoring an old tab can also restore sessionStorage.
    // Keep danger first, and let the pilot choose the same-tab shortcut.
    await open(true);
    await wait("!!$('.voyage[data-tab=now][data-report=orbit]') && !!$('[data-k=Greybox]')");
    await tap('Greybox');
    await wait("v.focus==='5-15'");
    const pid=b.pid;
    await b.restart();
    assert.notEqual(b.pid,pid);
    await open(true);
    await wait("!!$('.voyage[data-tab=now][data-report=orbit]')");
    assert.equal(await read("!!$('[data-k=return-rig]') || !!v.focus || !!v.field"),false);
    await frozen('visitor');
    await read('window.sceneLife.clear()');
    const back="$('[data-k=return-rig]')?.textContent";
    await wait(back+"?.includes('Credited today')");
    assert.equal(await read('!!v.focus || !!v.field'),false);
    await frozen('credited');
    // The danger reading can arrive just before a pointer lands on the
    // previous frame. A delayed tap must not move the camera off the raid.
    await read(`(()=>{const button=$('[data-k=return-rig]');window.sceneLife.arrive();button.click()})()`);
    await wait("!!$('.voyage[data-tab=now][data-report=orbit]') && !$('[data-k=return-rig]')");
    assert.equal(await read('!!v.focus || !!v.field'),false);
    await read('window.sceneLife.clear()');
    await patch("p.retainedSteps=new Set(['5-15'])");
    await wait(back+"?.includes('Shift unconfirmed')");
    await frozen('unconfirmed');
    await patch("p.retainedSteps.clear();p.day.day='821';Object.assign(step,{solvedToday:false,attempt:'3',activationBlocker:'',submissionBlocker:'inactive'})");
    await wait(back+"?.includes('New attempt')");
    await frozen('new');
    await patch("p.day.day='822';step.progress=0;step.nextStep=1");
    await wait(back+"?.includes('Run reset')");
    assert.doesNotMatch(await read("$('.hl-choices').innerText"),/Inspect Greybox/);
    await frozen('reset');
    await tap('return-rig');
    await wait("v.field?.inspectedId==='5-15' && $('.hf-info p').textContent.includes('Step 1/6')");
    await frozen('return');
    await tap('remember-rig');
    await tap('tab-now');
    await wait("!!$('.voyage[data-tab=now]') && !$('[data-k=return-rig]')");
    assert.equal(await read('f.orders.length'),0);
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · credit, browser exit, visitor, unavailable reading, new attempt and run reset');
  } finally {await b.close();}
}
const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  for (const view of [[1360,820,false],[390,844,true],[320,568,true],[844,390,true]]) await run(site,...view);
} finally {await site.close();}
