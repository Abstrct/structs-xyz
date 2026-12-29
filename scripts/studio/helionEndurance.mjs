/**
 * A sustained Helion session in a disposable browser. Compare like-for-like
 * checkpoints in one tab. The phone viewport runs on this desktop's GPU.
 *
 * STUDIO_DIST=dist node scripts/studio/helionEndurance.mjs [--phone | --touch] [--quick] [--control] [--profile] [--pins] [--opening]
 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser,serveSite,sleep,GL } from './cdp.mjs';
import { offline,setup,types } from './landfall.mjs';
import { installLife } from './lifeFixture.mjs';
import { installTactics } from './bridgeFixture.mjs';
import { installRaid } from './raidFixture.mjs';
import { attachProfile,summarizeProfile } from './sceneProfile.mjs';

const touch=process.argv.includes('--touch');
const opening=process.argv.includes('--opening');
const phone=touch || process.argv.includes('--phone'),quick=opening || process.argv.includes('--quick');
const control=process.argv.includes('--control');
const profiling=opening || process.argv.includes('--profile');
const width=phone?390:1360,height=phone?844:820, seconds=quick?35:600;
const view=phone?'phone':'desktop';
const cpuThrottle=Number(process.env.STUDIO_CPU_THROTTLE ?? 1);
if (!Number.isFinite(cpuThrottle) || cpuThrottle<1) throw Error('CPU throttle must be a number of 1 or more.');
if (!['metal','swiftshader'].includes(GL)) throw Error('Use metal or swiftshader for the GL backend.');
const out=process.env.STUDIO_ENDURANCE_DIR || 'studio/reports/endurance';
mkdirSync(out,{recursive:true});
if (process.env.STUDIO_URL) throw Error('Use an isolated build, without STUDIO_URL.');
const site=await serveSite();

// Collect only timing, scene names and rendering counts. No identity, route
// parameters, orders, chat or other game content enter the report.
function measure(empty=false) {
  const started=performance.now();
  const meter=window.endurance={phase:empty?'blank':'harbor',frames:[],taps:[],limits:{},lost:0,started,
    gaps:[],arrivals:[],sizes:{},tasks:null,render:null,minutes:[],visibilityChanges:0};
  let last=started,previous=meter.phase,called=started;
  // Compare frame gaps to actual long tasks. An overlap is useful for
  // profiling, but doesn't by itself identify a cause or measure GPU time.
  if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
    meter.tasks=[];
    const observer=new PerformanceObserver(list=>{
      for (const t of list.getEntries()) meter.tasks.push([t.startTime,t.startTime+t.duration]);
    });
    observer.observe({type:'longtask'});
  }
  // Keep duration buckets only. Browser attribution may include script
  // URLs, function names or event targets. None belong in this report.
  if (PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) {
    meter.render=[];
    const observer=new PerformanceObserver(list=>{
      for (const t of list.getEntries()) {
        const end=t.startTime+t.duration;
        meter.render.push({
          start:t.startTime,end,
          durationMs:Math.round(t.duration),
          beforeRenderMs:Math.round(t.renderStart?t.renderStart-t.startTime:t.duration),
          styleToEndMs:Math.round(t.styleAndLayoutStart?end-t.styleAndLayoutStart:0),
          scriptMs:Math.round(t.scripts.reduce((n,s)=>n+s.duration,0)),
          forcedLayoutMs:Math.round(t.scripts.reduce((n,s)=>n+s.forcedStyleAndLayoutDuration,0)),
          pauseMs:Math.round(t.scripts.reduce((n,s)=>n+s.pauseDuration,0)),
        });
      }
    });
    observer.observe({type:'long-animation-frame'});
  }
  document.addEventListener('visibilitychange',()=>meter.visibilityChanges++);
  if (!empty) window.__structs.engine.canvas.addEventListener('webglcontextlost',()=>meter.lost++);
  document.addEventListener('click',event=>{
    const at=performance.now(),phase=meter.phase;
    meter.input=at;
    const start=meter.frames.length;
    const key=phase==='choice' ? event.target.closest('[data-k]')?.dataset.k : undefined;
    // A double animation frame estimates time to the next painted response.
    requestAnimationFrame(()=>requestAnimationFrame(()=>meter.taps.push([phase,performance.now()-at,start,key])));
  },true);
  const frame=now=>{
    const s=empty?null:window.__structs.engine.stats;
    const dt=now-last,at=performance.now();
    if (dt>0) {
      // A slow handoff to the callback can be followed by a jump in the
      // browser's frame timestamp. Keep actual arrival times separately.
      const minute=meter.minutes[Math.floor((now-started)/60000)]??={frames:0,gaps:0,late:0};
      minute.frames++;
      if (dt>50) minute.gaps++;
      if (at-called>50) {
        minute.late++;
        const dt=at-called;
        if (meter.arrivals.length<8 || dt>meter.arrivals.at(-1).dt) {
          meter.arrivals.push({begin:called,dt,previous,phase:meter.phase,lagMs:Math.round(at-now),
            frameTimestampGapMs:Math.round(now-last),lastInputMs:meter.input?Math.round(at-meter.input):null});
          meter.arrivals.sort((a,b)=>b.dt-a.dt);
          meter.arrivals.length=Math.min(meter.arrivals.length,8);
        }
      }
      meter.frames.push([meter.phase,dt]);
      const size=empty?'blank':s.width+'×'+s.height;
      meter.sizes[size]=(meter.sizes[size] || 0)+1;
      if (dt>50 && (meter.gaps.length<8 || dt>meter.gaps.at(-1).dt)) {
        meter.gaps.push({begin:last,dt,previous,phase:meter.phase,size,calls:s?.calls,triangles:s?.triangles,hidden:document.hidden,
          callbackGapMs:Math.round(at-called),previousLagMs:Math.round(called-last),lagMs:Math.round(at-now)});
        meter.gaps.sort((a,b)=>b.dt-a.dt);
        meter.gaps.length=Math.min(meter.gaps.length,8);
      }
    }
    last=now;previous=meter.phase;called=at;
    if (s) for(const k of ['triangles','calls','textures','geometries'])
      meter.limits[k]=Math.max(meter.limits[k] || 0,s[k] || 0);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function summary() {
  const {frames,taps,limits,lost,started,tasks,gaps,sizes,visibilityChanges}=window.endurance;
  function sample(values) {
    if (!values.length) return {samples:0};
    const ordered=values.slice().sort((a,b)=>a-b);
    const round=n=>Math.round(n*10)/10;
    return {samples:values.length,meanMs:round(values.reduce((a,b)=>a+b,0)/values.length),
      p95Ms:round(ordered[Math.floor(.95*values.length)]),worstMs:round(ordered.at(-1))};
  }
  function cadence(values) {
    const s=sample(values);
    return {...s,fps:Math.round(10000*values.length/values.reduce((a,b)=>a+b,0))/10,
      over50ms:values.filter(ms=>ms>50).length};
  }
  const phase={};
  for (const [key,ms] of frames) (phase[key]??=[]).push(ms);
  // Keep the six scenes comparable. Within choice, count callback gaps from
  // each switch until the next click. The first target pick ends raid-surface.
  const frontSwitches={};
  for (const action of ['home-alarm','raid-home','tab-fleet','raid-surface']) {
    const ds=[],clicks=[];
    for (const [i,[,ms,start,key]] of taps.entries()) {
      if (key!==action) continue;
      clicks.push(ms);
      for (const [,dt] of frames.slice(start,taps[i+1]?.[2])) ds.push(dt);
    }
    frontSwitches[action]={...cadence(ds),clickToSecondFrame:sample(clicks)};
  }
  const {arrivals,render}=window.endurance;
  const describe=({begin,dt,...snapshot})=>{
    const animation=render?.filter(r=>r.start<begin+dt && r.end>begin).sort((a,b)=>b.durationMs-a.durationMs)[0];
    return {
      ...snapshot,atMs:Math.round(begin-started),gapMs:Math.round(dt),
      animation:animation && Object.fromEntries(Object.entries(animation).filter(([k])=>k.endsWith('Ms'))),
      longTaskOverlapMs:tasks && Math.round(tasks.reduce((ms,[a,b])=>
        ms+Math.max(0,Math.min(b,begin+dt)-Math.max(a,begin)),0)),
    };
  };
  return {frames:cadence(frames.map(row=>row[1])),minutes:window.endurance.minutes,frontSwitches,
    stalls:gaps.map(describe),lateCallbacks:arrivals.map(describe),longAnimations:render?.length,visibilityChanges,renderSizes:sizes,
    scenes:Object.fromEntries(Object.entries(phase).map(([k,ds])=>[k,{
      ...cadence(ds),clickToSecondFrame:sample(taps.filter(([p])=>p===k).map(([,ms])=>ms)),
    }])),
    clickToSecondFrame:sample(taps.map(([,ms])=>ms)),peak:limits,contextLosses:lost};
}
let b;
try {
  b=await openBrowser({w:width,h:height,dpr:1,mobile:phone},{
    siteBase:site.base,reducedMotion:false,init:'if(location.protocol==="http:"){('+offline+')();localStorage.setItem("structs.muted","1");}',
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost']});
  const external=[];
  b.on(({method,params})=>{
    if (method!=='Network.requestWillBeSent') return;
    const req=params.request;
    if (/^https?:/.test(req.url) && (!(req.url.startsWith(site.base+'/')) || req.method!=='GET')) external.push(req.method);
  });
  const read=expr=>b.evaluate(`(()=>{const $=s=>document.querySelector(s),x=window.__structs,
    v=x?.screens().live,field=v?.field,f=window.fixture,l=window.sceneLife,m=window.endurance;
    return (${expr});})()`);
  const wait=async expr=>{
    for(let n=0;n<160;n++) {
      assert.deepEqual(b.problems,[]);
      const value=await read(expr);
      if (value) return value;
      await sleep(80);
    }
    throw Error('Scene did not settle · '+expr);
  };
  const hit=async key=>{
    const pt=await wait(`(()=>{const a=$('[data-k="${key}"]');
      if(!a || a.disabled) return;
      const r=a.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      if (a.contains(document.elementFromPoint(x,y))) return {x,y};
    })()`);
    if (touch) {
      await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]});
      await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else for(const type of ['mousePressed','mouseReleased'])
      await b.send('Input.dispatchMouseEvent',{...pt,type,button:'left',clickCount:1});
    await sleep(300);
  };
  await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
  // Bracket play in the same tab with a blank page. Match the browser,
  // viewport and scheduling priority without loading any game code.
  const baseline=async()=>{
    await wait('location.href==="about:blank" && !x');
    await b.evaluate('('+measure+')(true)');
    await sleep(15000);
    const {frames,stalls,visibilityChanges}=await b.evaluate('('+summary+')()');
    assert.ok(frames.samples>0 && stalls.every(s=>s.phase==='blank'));
    return {frames,stalls,visibilityChanges};
  };
  const controls=control?{before:await baseline()}:undefined;
  await b.send('Page.navigate',{url:site.base+'/command'});
  await wait("!$('#boot') && !!$('.lf-guest')");
  await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); (${installLife})(); (${installRaid})();`);
  await wait("v?.active && !!$('[data-k=play-raid]')");
  await sleep(1200);
  // An opt-in collection probe, strictly before the timed run. Reusing
  // a pin while aiming must never keep old generations of buttons alive.
  if (process.argv.includes('--pins')) {
    await read('window.oldMarks=[]');
    for (let i=0;i<5;i++) {
      await hit('tab-home');
      await wait("field?.phase==='browse' && !!$('.hl-pin')");
      await read("window.oldMarks.push(...[...document.querySelectorAll('.hl-pin')].map(el=>new WeakRef(el)))");
      await hit('tab-now');
      await wait("!field && v.tab==='now'");
    }
    for (let i=0;i<2;i++) {
      const answer=await b.send('HeapProfiler.collectGarbage');
      assert.ok(!answer.error);
      await sleep(100);
    }
    const [total,left]=await read("[window.oldMarks.length,window.oldMarks.filter(m=>m.deref() && !m.deref().isConnected).length]");
    console.log(view,'retained pins',left,'of',total);
    assert.ok(total>0 && !left,'Detached pins survived collection');
    await read('delete window.oldMarks');
  }
  await b.evaluate('('+measure+')()');
  const metrics=async()=>{
    const {result}=await b.send('Performance.getMetrics');
    return Object.fromEntries(result.metrics.map(({name,value})=>[name,value]));
  };
  let start;
  if (profiling) {
    await b.send('Performance.enable');
    await b.evaluate('('+attachProfile+')()');
    start=await metrics();
  }
  const began=Date.now(), checkpoints=[];
  const state=async (phase,update='f.touch()')=>{
    await read(`m.phase='${phase}',${update}`);
    await sleep(quick?420:1300);
  };
  do {
    const lap=checkpoints.length+1;
    await state('harbor','l.clear()');
    await hit('tab-home');
    await hit('layer-land');
    await hit('pin-5-14');
    await wait("field?.inspectedId==='5-14'");
    await state('blockade','l.arrive()');
    await wait("!!$('[data-k=tab-now]')");
    await hit('tab-now');
    await state('orbit','l.clear(),f.away()');
    await hit('tab-fleet');
    await wait("field?.phase==='raid' && !!$('.hr-strip')");
    await hit('pin-5-4');
    await hit('pin-5-89');
    await wait("!!$('[data-k=commit-fire]:enabled')");
    await state('choice','f.away(true)');
    await hit('home-alarm');
    await wait("!$('[data-k=commit-fire]')");
    await hit('raid-home');
    await wait("field?.inspectedId==='5-14'");
    await hit('tab-fleet');
    await wait("field?.phase==='raid' && !!$('.hr-strip') && !field.source");
    await hit('raid-surface');
    await hit('pin-5-2');
    await hit('pin-5-99');
    await wait("!!$('[data-k=commit-fire]:enabled')");
    await state('defenses');
    await hit('tab-now');
    await state('return','l.clear()');
    await wait("!field && v.tab==='now'");
    assert.ok(await read("x.txq.paused && !x.pow.settings.enabled && !f.orders.length"));
    assert.deepEqual(external,[]);
    const row=await read(`({lap:${lap},seconds:${Math.round((Date.now()-began)/1000)},textures:x.engine.stats.textures,
      geometries:x.engine.stats.geometries,nodes:document.getElementsByTagName('*').length,
      detached:v.world.rack?.size || 0,harborCombat:!!v.world.battle,
      heapMiB:performance.memory?Math.round(performance.memory.usedJSHeapSize/1048576):null})`);
    assert.ok(row.detached<=8);
    // Includes documents and listeners still waiting for GC. A plateau
    // after collection is more useful than a single high-water mark.
    const {result:counts}=await b.send('Memory.getDOMCounters');
    if (counts) row.dom={documents:counts.documents,nodes:counts.nodes,listeners:counts.jsEventListeners};
    checkpoints.push(row);
    if (lap===1 || lap%5===0) console.log(view,JSON.stringify(row));
  } while(!opening && (profiling && quick ? checkpoints.length<5 : Date.now()-began<seconds*1000));
  // The harness sorts thousands of samples. Stop counting page work
  // before calculating the report so that sorting stays outside the run.
  const end=profiling?await metrics():null;
  const data=await b.evaluate('('+summary+')()');
  if (profiling) {
    const times=['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration'];
    const totals=Object.fromEntries(times.map(k=>[k+'Ms',Math.round(1000*(end[k]-start[k]))]));
    for (const k of ['LayoutCount','RecalcStyleCount']) totals[k]=end[k]-start[k];
    assert.ok(Object.values(totals).every(n=>Number.isFinite(n) && n>=0));
    const phases=await b.evaluate('('+summarizeProfile+')()');
    assert.ok(Object.keys(phases).length===6 && Object.values(phases).every(x=>x.drawCalls.mean>0));
    const arrival=await read('m.arrival');
    assert.ok(arrival.firstDrawMs>0 && arrival.targetsMs>=arrival.firstDrawMs && arrival.lockMs>0,'first orbit and lock complete');
    data.profile={totals,phases,arrival};
  }
  if (control) {
    await b.send('Page.navigate',{url:'about:blank'});
    controls.after=await baseline();
  }
  const report={at:new Date().toISOString(),viewport:[width,height],dpr:1,gl:GL,quick,cpuThrottle,input:touch?'touch':'mouse',
    note:'Scripted Chrome on the host. Phone is viewport emulation. Frames are browser callbacks. Click timing starts at DOM dispatch. No hardware or player certification.',
    controls,checkpoints,...data};
  writeFileSync(out+'/'+view+(opening?'-opening':quick?'-quick':'')+(profiling?'-profile':'')+'.json',JSON.stringify(report,null,2)+'\n');
  assert.equal(data.contextLosses,0);
  assert.equal(data.minutes.reduce((n,m)=>n+m.frames,0),data.frames.samples);
  assert.equal(data.minutes.reduce((n,m)=>n+m.gaps,0),data.frames.over50ms);
  assert.equal(Object.values(data.renderSizes).reduce((a,b)=>a+b),data.frames.samples);
  assert.equal(Object.values(data.scenes).reduce((sum,s)=>sum+s.clickToSecondFrame.samples,0),data.clickToSecondFrame.samples);
  for (const [action,timing] of Object.entries(data.frontSwitches))
    assert.equal(timing.clickToSecondFrame.samples,checkpoints.length,action);
  assert.ok(data.stalls.length<=8 && data.stalls.every((s,i)=>!i || s.gapMs<=data.stalls[i-1].gapMs));
  assert.equal(data.lateCallbacks.length,Math.min(8,data.minutes.reduce((n,m)=>n+m.late,0)));
  assert.ok(data.lateCallbacks.every((s,i)=>!i || s.gapMs<=data.lateCallbacks[i-1].gapMs));
  assert.ok(data.frames.samples>seconds*5 && data.clickToSecondFrame.samples>=checkpoints.length*10);
  assert.deepEqual(b.problems,[]);
  console.log(view,'laps',checkpoints.length,JSON.stringify(data.frames),'input',JSON.stringify(data.clickToSecondFrame),'peak',JSON.stringify(data.peak));
} finally {
  await b?.close();
  await site.close();
}
