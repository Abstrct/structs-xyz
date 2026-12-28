/* A silent, fixed-step capture from the live game with an offline commander.
 * STUDIO_DIST=dist node scripts/studio/helionLifeReel.mjs [--proof] [--battle] [--phone]
 * --proof writes individual frames instead of running ffmpeg. */
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline, setup, types } from './landfall.mjs';
import { installTactics } from './bridgeFixture.mjs';
import { installLife } from './lifeFixture.mjs';
import { installBattle } from './harborFixture.mjs';

const phone=process.argv.includes('--phone');
const width=phone?390:1440, height=phone?844:864, rate=30;
const folder='studio/reports', proof=process.argv.includes('--proof');
const battle=phone || process.argv.includes('--battle');
mkdirSync(folder,{recursive:true});

// Yaw and pitch offsets from the game's inspection camera, plus dolly scale.
// Keep the final take continuous so the same pier and patrol remain in view.
const takes=phone ? [
  {name:'phone',duration:33.5,arrival:30,clear:1005,orders:{85:'block',298:'planet',438:'burst'}},
] : battle ? [
  {name:'battle',duration:33.5,from:[-.085,-.052,1.045],to:[.085,-.028,1.013],arrival:36,clear:926,
    orders:{108:'block',174:'return',238:'miss',303:'planet',429:'armor',499:'channel',
      639:'bomb',774:'burst',849:'finish'}},
] : [
  {name:'patrol',duration:3,from:[-.115,-.062,1.04],to:[.056,-.017,.964]},
  {name:'extractor',duration:2,focus:'5-14',from:[-.21,-.108,.934],to:[.16,.016,.89]},
  {name:'refinery',duration:2,focus:'5-15',from:[-.645,.062,.937],to:[-.235,-.036,.91]},
  {name:'arrival',duration:10,from:[.1,-.05,1.025],to:[-.085,-.008,.983],arrival:42,clear:174},
];

function prepare(w,h,fps,phone) {
  const {engine,screens}=window.__structs;
  const bridge=screens().live, world=bridge.world;
  engine.renderer.setAnimationLoop(null);
  if (!phone && !bridge.hud.hidden) bridge.hide();
  const out=document.createElement('canvas');
  out.width=w; out.height=h;
  const ctx=out.getContext('2d',{alpha:false});
  engine.advance(.8,fps);
  window.exposePort=async(take,first,last)=>{
    for (let i=first;i<=last;i++) {
      if (!i) {
        if (phone) bridge.choose('now');
        else if (take.orders) {
          window.fixture.foes.get('5-90').health=4;
          window.fixture.p.structs.get('5-14').health=4;
          bridge.choose('home','','',true);
        }
        else if (take.focus) bridge.choose('home','',take.focus);
        else bridge.choose('now');
        world.resize(w,h);
      }
      // The network freshness window is wall time. Keep the sample current
      // even if encoding a second of game time takes a minute on software GL.
      if (i%fps===0) window.fixture.touch();
      if (i===take.arrival) window.sceneLife.arrive();
      if (i===take.clear) window.sceneLife.clear();
      if (take.orders?.[i]) {
        window.battleTrial.fire(take.orders[i]);
        // Let the first receipt import the same renderer used on the wire.
        for (let k=0;k<300 && !world.battle?.active;k++) await new Promise(r=>setTimeout(r,10));
        if (!world.battle?.active) throw Error('Missing exchange at '+i);
      }
      if (take.orders?.[i-44]) window.battleTrial.settle();
      if (i%fps===0 || i===take.arrival || i===take.clear) bridge.paint();
      if (phone) {
        // Follow the damaged escort into its existing controls. Only
        // inspection and local navigation, never an order.
        if (i===186) {
          const pin=document.querySelector('[data-k=pin-5-4][data-state=critical]');
          if (!pin?.offsetWidth) throw Error('Missing wounded escort');
          pin.click();
          for (let k=0;k<300 && !bridge.field;k++) await new Promise(r=>setTimeout(r,10));
        }
        if (i===256) document.querySelector('[data-k=tab-now]').click();
        if (i===530) {
          const link=bridge.dock.querySelector('[data-k=notice]');
          if (!link?.textContent.includes('Skylight destroyed')) throw Error('Missing loss link');
          link.click();
        }
        if (i===610) document.querySelector('.hl-drawer .vy-loss').click();
        // The orders stay untouched. Watch the old berth turn into a
        // real opening, then preview a replacement for the lost escort.
        if (i===725) {
          document.querySelector('[data-k=tab-fleet]').click();
          for (let k=0;k<300 && !bridge.field;k++) await new Promise(r=>setTimeout(r,10));
        }
        if (i===793) { window.battleTrial.releaseEscort(); bridge.paint(); }
        if (i===836) document.querySelector('[data-k="pin-9-123:space:0"]').click();
        if (i===910) document.querySelector('[data-k=plan-4]').click();
      } else {
        const t=i/(take.duration*fps-1), u=t*.48+.52*t*t*(3-2*t);
        const [yaw,pitch,zoom]=take.from.map((v,j)=>v+(take.to[j]-v)*u);
        world.center();
        world.drag(-w*yaw/2.4,h*pitch/1.45);
        world.dolly(Math.log(zoom)*1000);
      }
      // A fixed-step exposure can arrive sooner than the 40 ms display
      // throttle. Request a fresh reflection for this camera and wave phase.
      if (world.bay.mirror) world.bay.mirror.next=0;
      engine.advance(1/fps,fps);
      if (phone) {
        if (i===116 && !world.battle.active?.guard) throw Error('Missing interception');
        if (i===220 && !bridge.dock.textContent.includes('Guarding Spearpoint')) throw Error('Missing assignment');
        if (i===379 && world.battle.active?.kind!=='cannon') throw Error('Missing planetary fire');
        if (i===599 && !document.querySelector('.vy-loss')?.textContent.includes('Skylight')) throw Error('Missing loss');
        if (i===625 && !world.battle.replaying) throw Error('Missing replay');
        if (i===719 && (world.battle.active || world.wing.length!==1)) throw Error('Replay changed the patrol');
        if (i===760 && world.board.view.pieces[0]?.value!=='Lost') throw Error('Missing occupied berth');
        if (i===820 && world.board.view.pieces[0]?.state!=='open') throw Error('Berth never opened');
        if (i===1004 && !document.querySelector('[data-k=commit-build]:enabled')) throw Error('Missing blueprint preview');
      } else if (take.orders) {
        if (i===456 && world.battle.active?.guard?.typeId!==9) throw Error('Expected tank to block');
        if (i===578 && world.battle.active?.kind!=='counter') throw Error('Expected return fire in the channel');
        if (i===655 && world.battle.active?.mount!=='Plasma Bomb') throw Error('Lost the bomber pass');
        if (i===765 && world.damage.smoke.count!==24) throw Error('Missing critical damage on rig or escort');
        if (i===789 && world.battle.active?.projectiles!==3) throw Error('Lost the three-shot attack run');
        if (i===848 && (world.pool.has('5-4') || world.wing.length!==1)) throw Error('Escort returned after loss');
        if (i===924 && (world.pool.has('9-506') || !world.radar.parent || !world.radar.visible))
          throw Error('Expected only a radar return while the defeated fleet clears orbit');
        if (i===1004 && world.damage.smoke.count!==12) throw Error('Missing aftermath on the pier');
      }
    }
    const inspecting=phone && last>=186 && last<256;
    const replacing=phone && last>=725;
    if (bridge.hud.hidden===phone || window.fixture.orders.length ||
        (replacing ? world.board.view?.kind!=='fleet' :
          inspecting ? bridge.field?.source!=='5-4' : !world.bay.root.visible || world.selected!==(take.focus || '')) ||
        world.alert!==(last>=take.arrival && last<take.clear))
      throw Error('Unexpected live state in '+take.name+' frame '+last);
    if (phone) return;
    ctx.drawImage(engine.canvas,0,0,w,h);
    return out.toDataURL('image/jpeg',.97).split(',')[1];
  };
}

const site=await serveSite();
let browser,video,done;
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  browser=await openBrowser({w:width,h:height,dpr:phone?2:1,mobile:phone},{siteBase:site.base,reducedMotion:false,
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
    init:'('+offline+')();localStorage.setItem("structs.muted","1");'});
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
    ${battle?'('+installBattle+')();':''}
    window.__structs.engine.setLook('modern'); window.__structs.engine.setQuality('high');`);
  await wait(`(()=>{
    const {engine,screens}=window.__structs,w=screens().live?.world;
    return !!w?.patrol && w.wing.length===2 && w.bay.root.visible && w.scene.background.image?.complete &&
      (engine.soft || (w.bay.mirror && (engine.compact || engine.focusPass))) &&
      ['5-14','5-15'].every(id=>w.pool.get(id)?.industry && w.pool.get(id).mode==='running');
  })()`);
  await browser.evaluate(`(${prepare})(${width},${height},${rate},${phone})`);
  if (!proof) {
    video=spawn('ffmpeg',['-y','-loglevel','error','-f','image2pipe','-framerate',String(rate),
      '-vcodec','mjpeg','-i','pipe:0','-an','-c:v','libx264','-pix_fmt','yuv420p','-crf','16',
      '-preset','medium','-movflags','+faststart',folder+(phone?'/harbor-phone.mp4':battle?'/harbor-battle.mp4':'/helion-life.mp4')],{stdio:['pipe','ignore','inherit']});
    done=once(video,'close');
  }
  for (const take of takes) {
    const frames=take.duration*rate;
    const samples=proof ? phone ? [0,57,103,115,123,166,207,246,278,317,330,366,381,454,466,486,590,627,646,719,765,822,883,1004] :
      battle ? [0,60,94,117,126,132,136,144,158,192,198,203,212,262,273,318,327,387,394,
      428,435,441,447,453,456,463,473,487,498,505,511,517,525,543,559,566,578,583,600,628,
      647,655,661,666,672,689,705,715,722,736,765,
      789,795,799,810,825,848,860,866,875,896,924,935,1004]
      : take.arrival ? [0,30,54,80,110,140,170,195,220,250,275,frames-1]
      : [0,Math.floor(frames/2),frames-1] : Array.from({length:frames},(_,i)=>i);
    let first=0;
    for (const i of samples) {
      const jpg=await browser.evaluate(`window.exposePort(${JSON.stringify(take)},${first},${i})`,90000);
      first=i+1;
      if (browser.problems.length) throw Error(browser.problems.join('\n'));
      if (phone && proof) await sleep(220);
      const data=phone ? await browser.shot('jpeg',96) : Buffer.from(jpg,'base64');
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
