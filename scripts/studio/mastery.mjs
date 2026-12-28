/** Guest drills driven through the live controls. No account or network.
 * STUDIO_DIST=dist reuses an existing build. STUDIO_MASTERY_SHOTS saves JPEGs.
 * STUDIO_MASTERY_WIDTHS=390,844 selects particular viewports.
 * STUDIO_MASTERY_PERF=1 also samples two seconds of live animation per game. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tsImport } from 'tsx/esm/api';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline } from './watchBrief.mjs';

const { stations } = await tsImport('../../src/game/mastery/catalogue.ts',import.meta.url);
const shots = process.env.STUDIO_MASTERY_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
const profiles = [
  { w:1440, h:900 }, { w:390, h:844, mobile:true },
  { w:320, h:568, mobile:true }, { w:844, h:390, mobile:true },
].filter(v => !process.env.STUDIO_MASTERY_WIDTHS || process.env.STUDIO_MASTERY_WIDTHS.split(',').includes(String(v.w)));
assert(profiles.length, 'Select a supported Mastery profile');

async function play(base, view) {
  const { w, h, mobile } = view;
  const clipboard = 'Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{window.testLink=text}}});';
  const b = await openBrowser(view, { siteBase:base, init:'(' + offline + ')();'+clipboard, reducedMotion:w===320,
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = expr => b.evaluate(`(() => {
    const $ = s => document.querySelector(s), api = window.__structs, screen = api?.screens().mastery, f = screen?.flight;
    const view = $('.mastery')?.dataset.view;
    return (${expr});
  })()`);
  const wait = async expr => {
    for (const until = Date.now()+16000; Date.now()<until; await sleep(45)) {
      const result = await read(expr);
      if (result) return result;
    }
    throw Error(w + ' waiting for ' + expr + '\n' + await read('document.body.innerText.slice(-800)') + '\n' + b.problems.join('\n'));
  };
  const shot = async label => {
    if (!shots) return;
    await sleep(label.endsWith('-station') ? 430 : 120);
    writeFileSync(join(shots, label + '-' + w + '.jpg'), await b.shot('jpeg',91));
  };
  const tap = async (key, x=240, y=270, whileHeld) => {
    const selector = key === 'field' ? '.sm-glass' : key.startsWith('trigger') ?
      '[data-trigger="' + key.at(-1) + '"]' : '[data-m="' + key + '"]';
    const target = '$(' + JSON.stringify(selector) + ')';
    await wait(target + '?.offsetWidth && !' + target + '.disabled');
    await read(target + '.scrollIntoView({block:"nearest",behavior:"instant"})');
    const point = await wait(`(() => {
      const el=${target}, r=el.getBoundingClientRect(), x=r.x+r.width*${x}/480, y=r.y+r.height*${y}/540;
      return el.contains(document.elementFromPoint(x,y)) && {x,y};
    })()`);
    const pointer = down => mobile
      ? b.send('Input.dispatchTouchEvent',{type:down?'touchStart':'touchEnd',touchPoints:down?[point]:[]})
      : b.send('Input.dispatchMouseEvent',{type:down?'mousePressed':'mouseReleased', ...point, button:'left', clickCount:1});
    await pointer(true);
    try { if (whileHeld) await whileHeld(); }
    finally { await pointer(false); }
  };
  // Advance only the active screen. Its own accumulator still consumes every
  // 60 Hz tick, records the inputs, produces the result and writes the log.
  const elapse = seconds => read(`(() => {
    const prev=api.engine.realDt;
    try { api.engine.realDt=${seconds}; screen.update(); } finally { api.engine.realDt=prev; }
  })()`);
  const bounds = async (label, playing=false) => {
    const errors = await read(`(() => {
      const bad=[];
      for (const e of document.querySelectorAll('.mastery button,.sm-glass,.sm-hint,.sm-stick')) {
        if (!e.offsetWidth) continue;
        const r=e.getBoundingClientRect();
        if (r.left < -1 || r.right > innerWidth+1 || (${playing} && (r.top < -1 || r.bottom > innerHeight+1)) ||
          e.matches('button') && (r.height<37 || r.width<37 || (!e.innerText && !e.getAttribute('aria-label'))) ||
          e.matches('.sm-glass') && (r.width<115 || r.height<115)) {
          bad.push([e.className,e.innerText, r.x,r.y,r.width,r.height]);
        }
      }
      if (document.documentElement.scrollWidth>innerWidth+1) bad.push('horizontal overflow');
      return bad;
    })()`);
    assert.deepEqual(errors, [], w + ' · ' + label + ' · ' + JSON.stringify(errors));
  };
  const ready = async () => {
    await wait('view==="running" && $(".sm-count") && !!f');
    await elapse(.8); await elapse(1.3);
    await wait('$(".sm-count")?.hidden && f?.state.tick>0');
  };

  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','ws://*','wss://*']});
    await b.send('Page.navigate',{url:base+'/mastery/mine-blaster'});
    await wait('!$("#boot") && view==="landing"');
    await tap('prev');
    await wait('location.pathname.endsWith("/reconnect")');
    await tap('systems');
    await wait('view==="systems" && document.querySelectorAll(".sm-systems button").length===9');
    await bounds('systems'); await shot('systems');
    await tap('mine-blaster');

    for (const [i,s] of stations.entries()) {
      if (i) await tap('next');
      await wait(`view==="landing" && location.pathname.endsWith("/${s.id}") && $(".sm-scene")?.naturalWidth`);
      assert.equal(await read('!!$("[data-m=daily],[data-m=classic]")'),false);
      assert(await read('parseFloat(getComputedStyle($(".sm-intro h1")).fontSize)>=25'),s.id+' title size at '+w);
      await bounds(s.id); await shot(s.id+'-station');
      await tap('practice');
      await ready();
      assert.equal(await read('f.tape.mode'),'practice');
      await bounds(s.id+' flight',true);
      if (!i) {
        await tap('pause');
        await wait('!!$("[data-m=resume]")');
        const tick = await read('f.state.tick');
        await elapse(3);
        assert.equal(await read('f.state.tick'),tick);
        await tap('resume');
        await elapse(1);
        await wait('$(".sm-count")?.hidden');
      }

      if (s.id==='reconnect') {
        // Central plug of the shared training board and its circle socket.
        await tap('field',240,242);
        await elapse(1.1);
        await wait('f.buttons[0]==="Release"');
        await tap('field',237,467);
        await elapse(1.7);
        assert.equal(await read('f.state.score'),1);
      } else if (s.id==='bunker-clean-up') {
        // A slow press can become a drag. Drive while the pointer is down
        // so release timing cannot cancel the destination before the sweep.
        await tap('field',190,255,async () => {
          await wait('Array.from(f.tape.events.values()).some(c=>c.tap && c.down)');
          await elapse(1.1);
        });
        await wait('Array.from(f.tape.events.values()).at(-1)?.down===false');
        assert(await read('f.state.score>0'));
        await tap('trigger0');
      } else if (s.id==='mine-blaster') {
        await tap('field');
        await wait('f.mine?.locks===1 && f.state.tick-f.mine.inputs[0].tick>8');
        if (mobile) await tap('trigger1');
        else for (const type of ['keyDown','keyUp']) await b.send('Input.dispatchKeyEvent',{type,key:'r',code:'KeyR'});
        await wait('f.mine?.resets===1');
      } else {
        if (s.id==='machine-chemical-romance') await tap('field',80,80);
        else if (s.id==='last-line-of-defense') await tap('field',95,67);
        else await tap(s.id==='containment' ? 'trigger2' : 'trigger0');
        await wait('Array.from(f.tape.events.values()).some(c=>c.tap||c.press)');
        await elapse(1.25);
      }
      await shot(s.id+'-playing');
      if (process.env.STUDIO_MASTERY_PERF) {
        const stats = await read(`new Promise(resolve => {
          const times=[];
          const sample=t=>{
            times.push(t);
            if(t-times[0]<2000)return requestAnimationFrame(sample);
            const gaps=times.slice(1).map((v,i)=>v-times[i]).sort((a,b)=>a-b);
            resolve({ fps:Math.round(gaps.length*1000/(t-times[0])), p95:gaps[Math.floor(.95*gaps.length)].toFixed(1) });
          };
          requestAnimationFrame(sample);
        })`);
        console.log(w, s.id, stats.fps+' fps, p95 '+stats.p95+' ms');
      }
      await elapse(32);
      await wait('view==="complete" && !!$(".sm-score")');
      const score = await read('$(".sm-score").textContent');
      assert.equal(await read('!!$("[data-m=submit],[data-m=post]")'),false);
      await bounds(s.id+' results');
      if (!i) {
        await shot('practice-result');
        await tap('copy');
        const link = new URL(await wait('window.testLink'));
        assert.equal(link.origin, new URL(base).origin);
        assert.equal(link.pathname, new URL(base+'/mastery/mine-blaster').pathname);
        assert.match(link.hash,/^#run=[\w-]+$/);
      }
      await tap('replay'); await ready();
      assert.equal(await read('!!$(".sm-stick")'),false,'Playback exposed the live controls');
      if (mobile) await tap('rate');
      else {
        await read('$("[data-m=rate]").focus()');
        for (const type of ['keyDown','keyUp']) await b.send('Input.dispatchKeyEvent',
          {type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:type==='keyDown'?'\r':undefined});
      }
      await wait('$("[data-m=rate]")?.textContent.includes("2×")');
      await elapse(16);
      await wait('view==="complete" && !!$(".sm-metric strong")');
      assert.equal(await read('$(".sm-metric strong").textContent'), score, s.id+' replay');
      await tap('back');
      assert.deepEqual(b.problems,[]);
    }
    await tap('records');
    await wait('view==="log" && !!$("[data-m=watch]")');
    assert.equal(await read('document.querySelectorAll("[data-m=watch]").length'),1);
    await bounds('logbook'); await shot('logbook');
    await tap('back'); await tap('next'); await tap('practice');
    await ready();
    assert.equal(await read('$(".sm-play header .sm-metric:nth-child(3) small").textContent'),'Ghost');
    await tap('pause'); await tap('leave');
    await wait('view==="landing" && !f');
    // Check the exact link made by Copy replay and a truncated recording.
    await read('api.navigate("/mastery/mine-blaster"+new URL(window.testLink).hash)');
    await wait('view==="invite" && !!$("[data-m=race]")');
    await bounds('invitation');
    await tap('race'); await ready();
    assert.equal(await read('f.tape.mode'),'practice');
    await tap('pause'); await tap('leave');
    await read('api.navigate("/mastery/mine-blaster#run=BAD")');
    await wait('view==="invite" && !!$(".sm-main p")');
    assert.equal(await read('!!$("[data-m=watch],[data-m=race]")'),false);
    assert.equal(await read('api.txq.jobs.length'),0);
    assert.deepEqual(b.problems,[]);
    console.log(w+'×'+h+' · all nine guest stations, input, clock, pause, results, replays, logbook, ghost and invitations passed.');
  } catch (err) {
    await shot('failed');
    throw err;
  } finally { await b.close(); }
}

const site = await serveSite();
try {
  assert(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  for (let i=0; i<profiles.length; i+=2) {
    const result = await Promise.allSettled(profiles.slice(i,i+2).map(v => play(site.base,v)));
    for (const r of result) if (r.status==='rejected') throw r.reason;
  }
} finally { await site.close(); }
