/* Exercise the production Codex with mouse and touch. Set STUDIO_MODEL_SHOTS
 * for full resolution frames, STUDIO_MODEL_QUICK=1 for fast art iteration. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline } from './landfall.mjs';

const shots = process.env.STUDIO_MODEL_SHOTS, quick = !!process.env.STUDIO_MODEL_QUICK;
if (shots) mkdirSync(shots,{recursive:true});

async function run(base, view) {
  const b = await openBrowser(view, {siteBase:base, reducedMotion:!!view.mobile,
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
    init:'('+offline+')();localStorage.setItem("structs.welcome.v1","1");localStorage.setItem("structs.muted","1");'});
  const read = exp => b.evaluate(`(() => {
    const api = window.__structs, cx = api?.screens().codex;
    const $ = key => document.querySelector('[data-k="cx:'+key+'"]');
    return (${exp});
  })()`);
  const wait = async exp => {
    for (let end=Date.now()+20000; Date.now()<end; await sleep(65)) {
      assert.deepEqual(b.problems,[]);
      const v = await read(exp);
      if(v) return v;
    }
    throw Error('waiting for '+exp+' · '+await read("document.body.innerText.slice(0,320)"));
  };
  const shot = async name => {
    if (!shots) return;
    await sleep(150);
    writeFileSync(join(shots,name+'-'+view.w+'.jpg'),await b.shot('jpeg',96));
  };
  const mouse = (type,x,y,extra={}) => b.send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1,...extra});
  const touch = (type,...points) => b.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y],id)=>({x,y,id}))});
  const tap = async key => {
    const {x,y} = await wait(`(() => {
      const el=$('${key}'), box=el?.getBoundingClientRect();
      if(!box || !box.width || box.height<40) return false;
      const x=box.x+box.width/2,y=box.y+box.height/2;
      return el.contains(document.elementFromPoint(x,y)) && {x,y};
    })()`);
    if (view.mobile) { await touch('touchStart',[x,y]); await touch('touchEnd'); }
    else { await mouse('mousePressed',x,y); await mouse('mouseReleased',x,y); }
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*','ws://*']});
    await b.send('Page.navigate',{url:base+'/codex/1'});
    await wait("cx?.mesh && !document.querySelector('#boot,.guide-card') && cx.u.uShow.value>1.3 && [...document.querySelectorAll('.codex-thumb img')].every(i=>i.naturalWidth)");
    await shot('codex');
    await tap('inspect');
    await wait('cx.inspecting');
    await sleep(330);
    await shot('flagship');
    const {w,h}=view,x=Math.round(w*.5),y=Math.round(h*.5);
    const start=await read("cx.spin");
    if (view.mobile) {
      await touch('touchStart',[x-95,y]);
      await touch('touchMove',[x+99,y-24]);
      await touch('touchEnd');
      await wait('!cx.drag');
      await touch('touchStart',[x-40,y],[x+40,y]);
      await touch('touchMove',[x-50,y],[x+50,y]);
      await touch('touchMove',[x-50,y]);
      const held = await read('cx.targetRot');
      await touch('touchMove',[x-48,y]);
      await touch('touchEnd');
      assert.ok(Math.abs(await read('cx.targetRot')-held)<.08,'Dropping the pinch jumped the turntable');
    } else {
      await mouse('mousePressed',x,y);
      await mouse('mouseMoved',x+194,y-24,{buttons:1});
      await mouse('mouseReleased',x+194,y-24);
      await b.send('Input.dispatchMouseEvent',{type:'mouseWheel',x,y,deltaX:0,deltaY:-145});
    }
    await wait('cx.zoom>1.1 && Math.abs(cx.spin-('+start+'))>1.7 && !cx.drag');
    await sleep(300);
    await shot('drives');
    await tap('reset');
    await wait('cx.zoom===1 && Math.abs(cx.spin-cx.targetRot)<.005');
    await tap('next');
    await wait("cx.typeId===2");
    await tap('prev');
    await wait('cx.typeId===1');
    await tap('in'); await wait('cx.zoom>1');
    await tap('out'); await wait('cx.zoom<=1.001');
    if (!quick) {
      for (let id=2; id<=22; id++) {
        await tap('next');
        await wait('cx.typeId==='+id+' && cx.meshModel && cx.u.uShow.value>1');
        if ([2,5,8,10,11,14,15,17,20,22].includes(id)) await shot('unit-'+id);
      }
      await tap('next');
      await wait('cx.typeId===1');
      if (!view.mobile) {
        // Render consecutive simulation frames in a single turn. Read the
        // canvas before the compositor clears the drawing buffer.
        const samples=await read(`(() => {
          const copy=document.createElement('canvas');
          copy.width=1200;copy.height=510;
          const g=copy.getContext('2d',{willReadFrequently:true});
          const angles=[],diffs=[];
          let prev;
          cx.targetRot=cx.rest=cx.spin+.28;
          for(let i=0;i<8;i++) {
            api.step(1/60);
            angles.push(cx.spin);
            const c=api.engine.canvas;
            g.drawImage(c,c.width*.18,c.height*.16,c.width*.64,c.height*.68,i%4*300,Math.floor(i/4)*255,300,255);
            const now=g.getImageData(i%4*300,Math.floor(i/4)*255,300,255).data;
            let err=0;
            if(prev) {
              for(let j=1;j<now.length;j+=4) err+=Math.abs(now[j]-prev[j]);
              diffs.push(err/(now.length/4));
            }
            prev=now;
          }
          return {angles,diffs,url:copy.toDataURL()};
        })()`);
        if (shots) writeFileSync(join(shots,'motion.png'),Buffer.from(samples.url.split(',')[1],'base64'));
        assert.ok(samples.angles.every((a,i)=>!i || a>samples.angles[i-1]), 'turn angles '+samples.angles);
        assert.ok(samples.diffs.every(d=>d>.01 && d<18), 'frame changes '+samples.diffs);
        console.log('Mean absolute changes in adjacent frames',samples.diffs.map(d=>d.toFixed(2)));
      }
    }
    await tap('back');
    await wait("!cx.inspecting && cx.camera.zoom===1 && document.activeElement===$('inspect')");
    if (!quick && !view.mobile) {
      await tap('paint');
      await wait("cx.faction==='enemy' && cx.u.uShow.value>1.2");
      await tap('damage');
      await wait("cx.damaged && cx.u.uShow.value>1.2");
      await shot('damage');
      await tap('fire');
      await wait('cx.firing && cx.dummy.visible');
      await shot('fire');
    }
    assert.deepEqual(b.problems,[]);
    console.log('Codex',view.w,'drag, tilt, zoom, reset, step, restore');
  } finally { await b.close(); }
}
const site = await serveSite();
try {
  await run(site.base,{w:1440,h:900,dpr:quick?1:2});
  await run(site.base,{w:390,h:844,mobile:true,dpr:2});
} finally {await site.close();}
