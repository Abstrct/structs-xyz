/* Run node scripts/studio/droids.mjs against a temporary build, or set
 * STUDIO_DIST=dist and STUDIO_DROID_SHOTS=studio/reports/droids. Only the
 * first setup step is visited. No wallet, guild traffic or transaction.
 * STUDIO_DROID_QUICK=1 captures just the desktop Goggle Core and poses. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline } from './landfall.mjs';

const shots = process.env.STUDIO_DROID_SHOTS;
const quick = process.env.STUDIO_DROID_QUICK === '1';
if (shots) mkdirSync(shots, { recursive: true });

// Goggle Core first, then cover all eight heads, six gaits and five arm types.
const keys = ['3-18-28-3-18', '1-1-1-4-2', '6-9-11-7-13', '2-36-15-1-34',
  '4-43-32-2-42', '5-51-23-6-56', '2-22-8-5-70', '3-30-2-8-84'];
const parts = ['background', 'body', 'arms', 'neck', 'head'];
const attrs = key => {
  const values = key.split('-').map(Number);
  return Object.fromEntries(parts.map((name,i) => [name, values[i]]));
};

// Measure the animated vertices projected by the hangar camera. An unclipped
// canvas alone cannot tell us whether feet are under the parts console.
function bounds() {
  const { preview, camera } = window.__structs.screens().lobby;
  const mesh = preview.mesh;
  const p = mesh.position.clone();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
    mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld).project(camera);
    const x = (1+p.x)*innerWidth/2, y = (1-p.y)*innerHeight/2;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const r = document.querySelector('.su-stage').getBoundingClientRect();
  return { inside:x0 >= r.left && x1 <= r.right && y0 >= r.top && y1 <= r.bottom,
    height:y1-y0, stage:r.height, width:x1-x0 };
}

async function run(base, mobile) {
  const w = mobile ? 390 : 1440, h = mobile ? 844 : 900;
  const draft = JSON.stringify({ attrs:attrs(keys[0]), name:'Nova' });
  const b = await openBrowser({ w, h, mobile, dpr:2 }, {
    siteBase:base, reducedMotion:true, flags:['--mute-audio', '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
    init:`(${offline})(); sessionStorage.setItem('structs.lobby.draft', ${JSON.stringify(draft)});`,
  });
  const read = code => b.evaluate(`(() => {
    const actor=window.__structs?.screens().lobby?.preview, $=s=>document.querySelector(s);
    return (${code});
  })()`);
  const wait = async code => {
    for (let end=Date.now()+15000; Date.now()<end; await sleep(60)) {
      assert.deepEqual(b.problems, []);
      if (await read(code)) return;
    }
    throw Error(w+' waiting for '+code+'\n'+await read('document.body.innerText.slice(0,350)'));
  };
  const capture = async name => {
    if (!shots) return;
    const rect = await read("$('.su-stage').getBoundingClientRect().toJSON()");
    const clip = { x:rect.x, y:rect.y, width:rect.width, height:rect.height, scale:1 };
    const { result } = await b.send('Page.captureScreenshot', { format:'jpeg', quality:95, clip });
    writeFileSync(join(shots, name+'-'+w+'.jpg'), Buffer.from(result.data,'base64'));
  };
  async function check(key) {
    await wait(`actor?.held==='${key}' && actor.mesh?.visible && $('.su-spec')?.textContent.includes('${key}')`);
    await read('document.fonts.ready.then(()=>true)');
    await sleep(180);
    const box = await b.evaluate(`(${bounds})()`);
    assert(box.inside && box.height>box.stage*.3 && box.width>35, key+' clipped or missing '+JSON.stringify(box));
    await capture(key);
    return key+' '+Math.round(box.height)+'px';
  }
  async function gesture(dx) {
    const { x,y } = await read("(() => {const r=$('.su-stage').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
    if (mobile) {
      await b.send('Input.dispatchTouchEvent',{ type:'touchStart',touchPoints:[{x,y}] });
      if (dx) await b.send('Input.dispatchTouchEvent',{ type:'touchMove',touchPoints:[{x:x+dx,y}] });
      await b.send('Input.dispatchTouchEvent',{ type:'touchEnd',touchPoints:[] });
    } else {
      await b.send('Input.dispatchMouseEvent',{ type:'mousePressed',button:'left',buttons:1,x,y,clickCount:1 });
      if (dx) await b.send('Input.dispatchMouseEvent',{ type:'mouseMoved',button:'left',buttons:1,x:x+dx,y });
      await b.send('Input.dispatchMouseEvent',{ type:'mouseReleased',button:'left',x:x+dx,y,clickCount:1 });
    }
  }
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*','ws://*']});
    await b.send('Page.navigate',{url:base+'/lobby'});
    await wait("!!$('.su-droid') && !$('#boot') && actor?.mesh?.visible");
    const summary = [await check(keys[0])];
    if (shots) writeFileSync(join(shots, 'creator-'+w+'.jpg'), await b.shot('jpeg',94));
    const changes = quick ? [] : keys.slice(1,mobile ? 3 : keys.length).concat(keys[0]);
    for (const key of changes) {
      // Exercise fast changes and the actual debounced part loader.
      await read(`(() => {
        const current = JSON.parse(sessionStorage.getItem('structs.lobby.draft')).attrs;
        for (const [part,index] of Object.entries(${JSON.stringify(attrs(key))})) {
          const delta=index-current[part];
          const step=$('[data-part='+part+']').querySelectorAll('.pr-step')[Number(delta>0)];
          for (let i=0;i<Math.abs(delta);i++) step.click();
        }
      })()`);
      summary.push(await check(key));
    }
    await gesture(-38);
    await wait("Math.abs(actor.group.rotation.y)>.4");
    await capture('turned');
    await gesture(0);
    await wait("actor.emoting==='cheer'");
    await sleep(440);
    await capture('cheer');
    if (shots) {
      // Sample the skinned mesh in adjacent frames, then across the entire
      // arm sweep. Copy before WebGL releases the drawing buffer.
      const strip = await read(`(() => {
        const engine = __structs.engine, rect = $('.su-stage').getBoundingClientRect();
        const c = engine.canvas, strip = document.createElement('canvas');
        strip.width = 4*340; strip.height = 3*340;
        const g = strip.getContext('2d');
        engine.renderer.setAnimationLoop(null);
        actor.play('wave');
        const step = [7,1,1,1,1,1,1,1,17,30,31,37];
        for (const [i,n] of step.entries()) {
          engine.advance(n/60);
          const size = Math.min(rect.width,rect.height);
          const x = rect.left+(rect.width-size)/2, y = rect.top+(rect.height-size)/2;
          g.drawImage(c,x*c.width/innerWidth,y*c.height/innerHeight,size*c.width/innerWidth,
            size*c.height/innerHeight,i%4*340,Math.floor(i/4)*340,340,340);
        }
        return strip.toDataURL('image/jpeg',.97).split(',')[1];
      })()`);
      writeFileSync(join(shots, 'wave-'+w+'.jpg'), Buffer.from(strip, 'base64'));
    }
    assert.deepEqual(await read('[__structs.wallet.accounts.length,__structs.txq.jobs.length]'),[0,0]);
    assert.deepEqual(b.problems, []);
    console.log(w+'×'+h+' · drag and emote passed · '+summary.join(' · '));
  } finally { await b.close(); }
}

const site=await serveSite();
try {
  assert(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  await run(site.base, false);
  if (!quick) await run(site.base, true);
} finally { await site.close(); }
