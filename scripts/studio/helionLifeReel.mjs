/* A silent, fixed-step capture from the live game with an offline commander.
 * STUDIO_DIST=dist node scripts/studio/helionLifeReel.mjs [--proof]
 * --proof writes individual frames instead of running ffmpeg. */
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline, setup, types } from './landfall.mjs';
import { installTactics } from './bridgeFixture.mjs';
import { installLife } from './lifeFixture.mjs';

const width=1440, height=864, rate=30;
const folder='studio/reports', proof=process.argv.includes('--proof');
mkdirSync(folder,{recursive:true});

// Yaw and pitch offsets from the game's inspection camera, plus dolly scale.
// Keep the final take continuous so the same pier and patrol remain in view.
const takes=[
  {name:'patrol',duration:3,from:[-.115,-.062,1.04],to:[.056,-.017,.964]},
  {name:'extractor',duration:2,focus:'5-14',from:[-.21,-.108,.934],to:[.16,.016,.89]},
  {name:'refinery',duration:2,focus:'5-15',from:[-.645,.062,.937],to:[-.235,-.036,.91]},
  {name:'arrival',duration:10,from:[.1,-.05,1.025],to:[-.085,-.008,.983],arrival:42,clear:174},
];

function prepare(w,h,fps) {
  const {engine,screens}=window.__structs;
  const bridge=screens().live, world=bridge.world;
  engine.renderer.setAnimationLoop(null);
  if (!bridge.hud.hidden) bridge.hide();
  const out=document.createElement('canvas');
  out.width=w; out.height=h;
  const ctx=out.getContext('2d',{alpha:false});
  engine.advance(.8,fps);
  window.exposePort=(take,first,last)=>{
    for (let i=first;i<=last;i++) {
      if (!i) {
        if (take.focus) bridge.choose('home','',take.focus);
        else bridge.choose('now');
        world.resize(w,h);
      }
      // The network freshness window is wall time. Keep the sample current
      // even if encoding a second of game time takes a minute on software GL.
      if (i%fps===0) window.fixture.touch();
      if (i===take.arrival) window.sceneLife.arrive();
      if (i===take.clear) window.sceneLife.clear();
      if (i%fps===0 || i===take.arrival || i===take.clear) bridge.paint();
      const t=i/(take.duration*fps-1), u=t*.48+.52*t*t*(3-2*t);
      const [yaw,pitch,zoom]=take.from.map((v,j)=>v+(take.to[j]-v)*u);
      world.center();
      world.drag(-w*yaw/2.4,h*pitch/1.45);
      world.dolly(Math.log(zoom)*1000);
      // A fixed-step exposure can arrive sooner than the 40 ms display
      // throttle. Request a fresh reflection for this camera and wave phase.
      if (world.bay.mirror) world.bay.mirror.next=0;
      engine.advance(1/fps,fps);
    }
    if (!bridge.hud.hidden || window.fixture.orders.length || !world.bay.root.visible ||
        world.selected!==(take.focus || '') || world.alert!==(last>=take.arrival && last<take.clear))
      throw Error('Unexpected live state in '+take.name+' frame '+last);
    ctx.drawImage(engine.canvas,0,0,w,h);
    return out.toDataURL('image/jpeg',.97).split(',')[1];
  };
}

const site=await serveSite();
let browser,video,done;
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  browser=await openBrowser({w:width,h:height,dpr:1},{siteBase:site.base,reducedMotion:false,
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
    init:'('+offline+')();'});
  await browser.send('Network.setBlockedURLs',{urls:['https://*','wss://*','ws://*']});
  const wait=async condition=>{
    for (let i=0;i<220;i++) {
      if (await browser.evaluate(condition)) return;
      if (browser.problems.length) throw Error(browser.problems.join('\n'));
      await sleep(85);
    }
    throw Error('Waiting for '+condition);
  };
  await browser.send('Page.navigate',{url:site.base+'/command'});
  await wait("!document.querySelector('#boot') && !!document.querySelector('.lf-guest')");
  await browser.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); (${installLife})();
    window.__structs.engine.setLook('modern'); window.__structs.engine.setQuality('high');`);
  await wait(`(()=>{
    const {engine,screens}=window.__structs,w=screens().live?.world;
    return !!w?.patrol && w.wing.length===2 && w.bay.root.visible && w.scene.background.image?.complete &&
      (engine.soft || (w.bay.mirror && (engine.compact || engine.focusPass))) &&
      ['5-14','5-15'].every(id=>w.pool.get(id)?.industry && w.pool.get(id).mode==='running');
  })()`);
  await browser.evaluate(`(${prepare})(${width},${height},${rate})`);
  if (!proof) {
    video=spawn('ffmpeg',['-y','-loglevel','error','-f','image2pipe','-framerate',String(rate),
      '-vcodec','mjpeg','-i','pipe:0','-an','-c:v','libx264','-pix_fmt','yuv420p','-crf','16',
      '-preset','medium','-movflags','+faststart',folder+'/helion-life.mp4'],{stdio:['pipe','ignore','inherit']});
    done=once(video,'close');
  }
  for (const take of takes) {
    const frames=take.duration*rate;
    const samples=proof ? take.arrival ? [0,30,54,80,110,140,170,195,220,250,275,frames-1]
      : [0,Math.floor(frames/2),frames-1] : Array.from({length:frames},(_,i)=>i);
    let first=0;
    for (const i of samples) {
      const jpg=await browser.evaluate(`window.exposePort(${JSON.stringify(take)},${first},${i})`,90000);
      first=i+1;
      if (browser.problems.length) throw Error(browser.problems.join('\n'));
      const data=Buffer.from(jpg,'base64');
      if (proof) writeFileSync(`${folder}/life-${take.name}-${i}.jpg`,data);
      else if (!video.stdin.write(data)) await once(video.stdin,'drain');
    }
    console.log(take.name,frames,'frames');
  }
  if (video) {
    video.stdin.end();
    if ((await done)[0]!==0) throw Error('Video encoding failed');
  }
} finally {
  if (video && video.exitCode==null) video.kill();
  await browser?.close();
  await site.close();
}
