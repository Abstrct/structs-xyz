/* STUDIO_DIST=dist STUDIO_DPR=3 STUDIO_CPU_THROTTLE=4 STUDIO_LAPS=5 node scripts/studio/helionCombatTiming.mjs
 * Add STUDIO_RTT_MS=80 to delay only detail reads issued on rejoin.
 * STUDIO_VISITORS=2 puts another fleet behind Nova in the raid queue.
 * The defending pilot runs from one station share. Its fresh reading
 * should overlap the hull reads, but a slow answer can still finish last.
 * STUDIO_DIAGNOSTICS=1 adds instrumented GL and HUD observations. Use
 * a separate normal run for latency comparisons.
 * Opt-in comparison between local builds. JSON on stdout. No live URL,
 * audio, order submissions, screenshots, GL readbacks or tracing.
 */
import assert from 'node:assert/strict';
import {GL,openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';
import {installLife} from './lifeFixture.mjs';
import {installRaid} from './raidFixture.mjs';

// Injected only on a diagnostic run. Count allocations since the preceding
// submission, including any GPU objects discarded by a tab change between
// frames. No WebGL queries, tracing, readbacks or timing inside GL calls.
function installDiagnostics(engine,screen,current) {
  const gl=engine.renderer.getContext(),restore=[];
  let lap=0,last='',landed=false;
  const empty=()=>[0,0,0,0,0];
  let counts=empty();
  function wrap(object,key,handler) {
    const descriptor=Object.getOwnPropertyDescriptor(object,key),original=object[key];
    if (typeof original!=='function') throw Error('Missing diagnostic hook '+key);
    Object.defineProperty(object,key,{configurable:true,writable:true,value:handler(original)});
    restore.push(()=>descriptor?Object.defineProperty(object,key,descriptor):delete object[key]);
  }
  for (const [i,key] of ['createBuffer','deleteBuffer','createProgram','deleteProgram'].entries())
    wrap(gl,key,fn=>function(...args) {
      counts[i]++;
      return fn.apply(this,args);
    });
  wrap(gl,'bufferData',fn=>function(...args) {
    // WebGL 2's optional slice is in source elements, not bytes.
    const [,data,,offset=0,length=0]=args,bpe=data?.BYTES_PER_ELEMENT || 1;
    counts[4]+=typeof data==='number'?data:length?length*bpe:(data?.byteLength || 0)-offset*bpe;
    return fn.apply(this,args);
  });
  for (const key of ['paint','frame']) wrap(screen,key,fn=>function(...args) {
    const p=current();
    if (!lap || !p?.touch || p.start===undefined || p.seen) return fn.apply(this,args);
    const row=p.hud??={paint:0,paintMs:0,frame:0,frameMs:0};
    const start=performance.now();
    try {return fn.apply(this,args);}
    finally {
      row[key]++;
      row[key+'Ms']+=performance.now()-start;
    }
  });
  return {
    lap(){
      lap++;
      // The rig stayed on screen between laps. Don't count that pause
      // as another transition to home.
      last='homeAlert';
      counts=empty();
    },
    record(row,a) {
      if (!lap) return;
      const phase=a?.phase==='raid' && !a.arena?'scan':row.phase;
      const first=phase!==last;
      if (first) landed=false;
      const impact=!!a?.stage?.beat && !landed && a.stage.time>=a.stage.impact;
      landed||=impact;
      last=phase;
      row.diagnostic={lap,phase,first,impact,counts};
      counts=empty();
    },
    stop(){for (const undo of restore) undo();},
  };
}

// All timestamps, including trusted pointer event timestamps, share the
// page's performance clock. Wait inside the page so CDP polling doesn't
// compete with the render loop during an exchange.
function installMeter(rtt,diagnose) {
  const x=window.__structs,e=x.engine,s=x.screens().live,w=s.world,f=window.fixture,t=window.raidTrial;
  const key=k=>document.querySelector('[data-k="'+k+'"]');
  function safe() {
    if (f.p.address!=='fixture' || !x.txq.paused || x.pow.settings.enabled || f.orders.length ||
        x.txq.jobs.length || window.AudioContext || window.webkitAudioContext || e.reduceMotion)
      throw Error('Expected isolated commander with muted audio, no jobs and motion enabled');
  }
  const ready=a=>a?.phase==='raid' && a.arena && !a.request && !a.awaiting.size && !a.stage.beat;
  const health=id=>w.pool.get(id)?.health;
  const shield=()=>f.foes.get('5-96').health;
  const ship=f.p.structs.get('5-4'),guard=f.foes.get('5-88'),flag=f.p.structs.get('5-1');
  const escort=f.foes.get('5-92');
  // Keep the model references independent of the original hull IDs.
  guard.type=ship.type;
  f.foes.get('5-89').type=flag.type;
  let index=200;
  const joined=a=>ready(a) && !a.source && !a.targets.length && health(ship.id)===3 &&
    health(guard.id)===3 && health(flag.id)===6 && key('pin-5-89') &&
    (!escort || (a.arena.fleets.at(-1)?.id===escort.locationId && a.arena.power?.get(escort.owner) &&
      Number(a.arena.structs.get(escort.id)?.structAttributes.health)===escort.health)) &&
    Number(a.arena.structs.get('5-96')?.structAttributes.health)===shield();
  const actions={
    enter:['tab-fleet',joined],
    // Fleet is available on both builds. The newer shortcut is absent
    // from the baseline so use the same physical control on each.
    rejoin:['tab-fleet',joined],
    surface:['raid-surface',a=>a.line==='surface' && health('5-96')===shield() && key('pin-5-96')],
    orbit:['raid-orbit',a=>a.line==='orbit' && w.pool.has('5-89') && key('pin-5-89')],
    select:['pin-'+ship.id,a=>a.source===ship.id && key('pin-5-89')?.dataset.state==='ready'],
    lock:[null,a=>a.targets.includes('5-89') && key('commit-fire')?.disabled===false && w.overlay.course.visible],
    compare:['home-alarm',a=>!a.source && !a.targets.length && key('raid-home')],
    home:['raid-home',a=>a?.inspectedId==='5-14' && w.bay.root.visible && w.alert],
  };
  let pending,previous,frames=[],touches=[],signals=[];
  const diagnostic=diagnose?.(e,s,()=>pending);
  const sizes=new Set();
  // Keep setup, warmup, alarm delivery and all later combat reads at
  // fixture speed. Snapshot the response on request and delay its return,
  // independently for each request. Pass the original signal throughout.
  const fixtureRead=window.fetch,scans=[],timers=new Set();
  async function detail(scan,path,kind,request,init) {
    const signal=init.signal || request.signal,start=performance.now();
    const duplicate=scan.paths.has(path);
    scan.paths.add(path);
    scan.first??=start;
    scan.counts[kind]=(scan.counts[kind] || 0)+1;
    scan.peak=Math.max(scan.peak,++scan.active);
    try {
      const response=await fixtureRead(request,init);
      if (rtt) await new Promise((resolve,reject)=>{
        signal?.throwIfAborted();
        const finish=()=>{
          clearTimeout(timer);
          timers.delete(abort);
          signal?.removeEventListener('abort',abort);
        };
        const abort=()=>{finish();reject(signal?.reason || new DOMException('Stopped','AbortError'));};
        const timer=setTimeout(()=>{finish();resolve();},rtt);
        timers.add(abort);
        signal?.addEventListener('abort',abort,{once:true});
      });
      signal?.throwIfAborted();
      return response;
    } finally {
      scan.active--;
      if (signal?.aborted) scan.aborted++;
      scan.last=performance.now();
      if (duplicate) scan.duplicates.push({path,ms:scan.last-start});
    }
  }
  window.fetch=(request,init={})=>{
    const scan=pending?.scan;
    if (scan && !pending.seen && (init.method || request.method || 'GET')==='GET') {
      const path=new URL(request.url || request,location.href).pathname;
      const match=/^\/structs\/(planet|fleet|player|struct|substation)\/\d+-\d+$/.exec(path);
      if (match) return detail(scan,path,match[1],request,init);
      if (/^\/structs\/owner\/\d+-\d+\/reactor-diversity$/.test(path))
        return detail(scan,path,'diversity',request,init);
    }
    return fixtureRead(request,init);
  };
  function arm(name,test) {
    safe();
    if (pending || test(s.field)) throw Error('Invalid starting state for '+name);
    meter.done=new Promise(resolve=>{pending={name,test,resolve};});
  }
  // The world acts on pointerup. HUD buttons act on the click promoted
  // from that touch. Include promotion separately from handler duration.
  function capture(event) {
    const p=pending;
    if (!p?.touch || !event.isTrusted || event.pointerType!=='touch') return;
    const now=performance.now();
    if (event.type==='pointerdown') p.down=now;
    if (event.type==='pointerup') {p.release=event.timeStamp;p.dispatch=now;}
    if (event.type===p.type) {
      if (p.key && event.target.closest('[data-k]')?.dataset.k!==p.key) {
        event.stopImmediatePropagation();event.preventDefault();
        throw Error('Unexpected control for '+p.name);
      }
      p.start=now;
      if (p.name==='rejoin') {
        p.scan={paths:new Set(),counts:{planet:0,player:0,fleet:0,struct:0},peak:0,active:0,
          aborted:0,duplicates:[],waitingFrames:0,release:p.release};
        scans.push(p.scan);
      }
    }
  }
  function bubble(event) {
    const p=pending;
    if (!p?.touch || !event.isTrusted || event.pointerType!=='touch') return;
    if (event.type==='pointerdown') p.press=performance.now()-p.down;
    if (event.type===p.type) p.end=performance.now();
  }
  for (const type of ['pointerdown','pointerup','click']) {
    document.addEventListener(type,capture,true);
    document.addEventListener(type,bubble);
  }
  function point(name) {
    const [k,test]=actions[name];
    let pos;
    if (k) {
      const el=key(k);
      if (!el || el.disabled) return;
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      if (r.width && r.height && el.contains(document.elementFromPoint(x,y))) pos={x,y};
    } else {
      const center=w.pool.get('5-89')?.root.position.clone().project(w.camera),zone=document.querySelector('.hl-world');
      if (!center) return;
      search: for (const dx of [0,-16,16,-58,58,-110,110]) for (const dy of [0,12,-12,40,-40,85,-85]) {
        const x=(1+center.x)*innerWidth/2+dx,y=(1-center.y)*innerHeight/2+dy;
        if (document.elementFromPoint(x,y)===zone && w.pick(x,y)==='5-89') {pos={x,y};break search;}
      }
    }
    if (!pos) return;
    arm(name,test);
    Object.assign(pending,{touch:true,key:k,type:k?'click':'pointerup'});
    return pos;
  }
  function signal(name) {
    if (name==='alarm') {
      arm(name,()=>key('home-alarm'));
      pending.start=performance.now();
      f.away(true);
    } else {
      const counter=name==='counter';
      arm(name,a=>a.stage.beat?.kind===(counter?'counter':'shot'));
      pending.settled=a=>ready(a) && !a.targets.length && health(ship.id)===2 &&
        health(guard.id)===1 && health(flag.id)===(counter?6:4);
      pending.start=performance.now();
      // Deliver a synthetic attack receipt and publish a matching fresh
      // snapshot. No tap on Fire, no queued command, no wallet involved.
      t.fire(name);t.settle();
    }
    return meter.done;
  }
  const draw=e.draw;
  e.draw=function(screen,dt) {
    const start=performance.now();
    draw.call(this,screen,dt);
    const end=performance.now(),a=s.field,beat=a?.stage?.beat,info=e.renderer.info.render;
    const phase=beat ? beat.kind==='counter'?'counter':beat.guard?'intercept':'incoming' :
      a?.phase!=='raid'?w.alert?'homeAlert':'home':
      a.comparing?'compare':a.line==='surface'?'surface':a.beacon?'orbitAlert':'orbit';
    if (previous) {
      const row={phase,gap:end-previous,draw:end-start,calls:info.calls,triangles:info.triangles};
      frames.push(row);
      diagnostic?.record(row,a);
    }
    previous=end;
    sizes.add(e.canvas.width+'x'+e.canvas.height);
    const p=pending;
    if (!p || p.touch && p.end===undefined) return;
    if (!p.seen) {
      const accepted=p.test(a);
      if (p.scan) {
        if (key('home-alarm')) p.scan.alarm??=end;
        if (!accepted) {
          p.scan.waitingFrames++;
          // The ship and shield readings changed at home. A stale roster
          // must never offer a lock or accept a ship selection, even for
          // one draw before a later correct snapshot.
          if (a?.phase==='raid' && (a.source || a.targets.length || a.entries.size || key('commit-fire'))) {
            pending=undefined;
            p.resolve('Controls available before fresh roster');
          }
          return;
        }
        // Earlier builds didn't track power. New scans must read Vela's
        // station exactly once and cannot expose an unverified defense.
        if (a.arena.power && (!a.arena.power.get(guard.owner) || !p.scan.paths.has('/structs/substation/4-510') ||
            p.scan.counts.substation!==1 || p.scan.counts.diversity || p.scan.peak>6 || p.scan.duplicates.length)) {
          pending=undefined;
          p.resolve('Expected one fresh station reading and at most six concurrent reads without duplicates');
          return;
        }
        p.scan.drawn=end;
      }
      if (!accepted) return;
      if (p.touch) touches.push({action:p.name,press:p.press,dispatch:p.dispatch-p.release,
        promotion:p.start-p.dispatch,handler:p.end-p.start,frame:end-p.end,total:end-p.release,hud:p.hud});
      else signals.push({action:p.name,total:end-p.start});
      p.seen=true;
    }
    if (p.scan?.active || p.settled && !p.settled(a)) return;
    pending=undefined;
    p.resolve(true);
  };
  const meter=window.combatMeter={point,signal,
    state(){
      const a=s.field,p=pending;
      return {action:p?.name,delivered:p?.dispatch!==undefined,handled:p?.end!==undefined,
        drawn:!!p?.seen,phase:a?.phase,line:a?.line,beat:a?.stage?.beat?.kind,
        source:a?.source,targets:a?.targets,awaiting:a?.awaiting?.size,inspected:a?.inspectedId,
        hp:[ship,guard,flag].map(s=>health(s.id))};
    },
    reset() {
      safe();
      if (s.field?.inspectedId!=='5-14' || pending) throw Error('Expected the home rig between laps');
      diagnostic?.lap();
      // Replace damaged hulls in their berths between exchanges. A higher
      // health reading for the same hull would be a stale response.
      for (const unit of [ship,guard,flag]) {
        const fleet=x.store.fleets.get(unit.locationId),map=unit===guard?f.foes:f.p.structs;
        map.delete(unit.id);
        unit.id='5-'+(++index);
        unit.health=unit===flag?6:3;
        map.set(unit.id,unit);
        if (unit===flag) fleet.commandStruct=unit.id;
        else fleet[unit.ambit][unit.slot]=unit.id;
      }
      f.foes.get('5-89').defenders=[guard.id];
      actions.select[0]='pin-'+ship.id;
      // Also alternate a shield with no receipt to expose reused scans.
      f.foes.get('5-96').health=shield()===6?4:6;
      if (escort) escort.health=escort.health===3?2:3;
      f.touch();
    },
    start(){frames=[];touches=[];signals=[];previous=undefined;sizes.clear();},
    stop(){
      safe();
      diagnostic?.stop();
      window.fetch=fixtureRead;
      for (const abort of timers) abort();
      if (scans.some(scan=>scan.active)) throw Error('Outstanding detail reads at end of run');
      e.draw=draw;
      for (const type of ['pointerdown','pointerup','click']) {
        document.removeEventListener(type,capture,true);
        document.removeEventListener(type,bubble);
      }
      const reads=scans.map(({counts,peak,aborted,paths,duplicates,waitingFrames,first,last,release,alarm,drawn})=>({
        counts,peak,aborted,waitingFrames,count:paths.size+duplicates.length,duplicates,
        span:last-first,releaseToFirst:first-release,lastToFrame:drawn-last,releaseToAlarm:alarm-release,
      }));
      return {frames,touches,signals,reads,sizes:[...sizes],orders:f.orders.length,jobs:x.txq.jobs.length};
    },
  };
  safe();
  t.arrive();
}

function stats(rows,k) {
  const values=rows.map(row=>row[k]).sort((a,b)=>a-b);
  assert.ok(values.length && values.every(Number.isFinite),'Missing '+k);
  const q=p=>Number(values[Math.ceil(values.length*p)-1].toFixed(2));
  return [q(.5),q(.95),q(1)];
}
function group(rows,key,summary) {
  return Object.fromEntries([...new Set(rows.map(row=>row[key]))].map(name=>
    [name,summary(rows.filter(row=>row[key]===name))]));
}
const timing=rows=>({n:rows.length,total:stats(rows,'total')});
const touchStats=rows=>({...timing(rows),dispatch:stats(rows,'dispatch'),promotion:stats(rows,'promotion'),
  handler:stats(rows,'handler'),frame:stats(rows,'frame'),press:stats(rows,'press')});
const frameStats=rows=>({n:rows.length,gap:stats(rows,'gap'),over50:rows.filter(r=>r.gap>50).length,
  draw:stats(rows,'draw'),calls:stats(rows,'calls'),triangles:stats(rows,'triangles')});

function diagnosticReport(frames,touches) {
  const data=frames.filter(row=>row.diagnostic).map(({diagnostic,draw})=>({...diagnostic,draw}));
  const sum=rows=>rows.reduce((acc,{counts})=>acc.map((n,i)=>n+counts[i]),[0,0,0,0,0]);
  const draw=rows=>rows.length?{n:rows.length,ms:stats(rows,'draw')}:undefined;
  const byPhase=group(data,'phase',rows=>({
    gl:sum(rows),first:draw(rows.filter(r=>r.first)),impact:draw(rows.filter(r=>r.impact)),
    creatingPrograms:draw(rows.filter(r=>r.counts[2])),
    later:draw(rows.filter(r=>!r.first && !r.impact)),
  }));
  for (const phase of ['counter','intercept','incoming'])
    assert.equal(byPhase[phase]?.impact?.n,laps,'Expected one impact per lap for '+phase);
  const inputs=touches.map(({action,hud})=>({action,paint:0,frame:0,paintMs:0,frameMs:0,...hud}));
  return {
    scope:'Instrumented run. GL calls since prior draw, by receiving phase. CPU draw ms by phase transition, first impact and remaining frames.',
    glOrder:['createBuffer','deleteBuffer','createProgram','deleteProgram','bufferDataBytes'],
    glByLap:group(data,'lap',rows=>({total:sum(rows),...group(rows,'phase',part=>{
      const counts=sum(part);
      return counts.some(Boolean)?counts:undefined;
    })})),byPhase,
    hudScope:'Activation to first response. frame() measures HUD bounds and may run inside paint(). Times overlap.',
    hudByTouch:group(inputs,'action',rows=>({paintCalls:stats(rows,'paint'),paintMs:stats(rows,'paintMs'),
      frameCalls:stats(rows,'frame'),frameMs:stats(rows,'frameMs')})),
  };
}

const diagnostics=process.env.STUDIO_DIAGNOSTICS==='1';
const {STUDIO_DIST:dist,STUDIO_URL,STUDIO_DPR='3',STUDIO_CPU_THROTTLE='1',STUDIO_LAPS='5',STUDIO_RTT_MS='0'}=process.env;
assert.ok(dist && !STUDIO_URL,'Set STUDIO_DIST to an existing build and unset STUDIO_URL');
const rtt=Number(STUDIO_RTT_MS);
const visitors=Number(process.env.STUDIO_VISITORS || 1);
assert.ok([1,2].includes(visitors),'Expected one or two visitors');
assert.ok(Number.isInteger(rtt) && rtt>=0 && rtt<=500,'STUDIO_RTT_MS must be an integer from 0 to 500');
const dpr=Number(STUDIO_DPR),cpu=Number(STUDIO_CPU_THROTTLE),laps=Number(STUDIO_LAPS);
assert.ok([1,2,3].includes(dpr) && cpu>=1 && cpu<=20 && Number.isInteger(laps) && laps>=1 && laps<=30);
process.env.STUDIO_SILENT='1';
const view={w:390,h:844,mobile:true,dpr};
async function run(site) {
  const b=await openBrowser(view,{siteBase:site.base,reducedMotion:false,
    init:'('+offline+')();localStorage.setItem("structs.muted","1");',
    flags:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const send=async(method,args)=>{
    const result=await b.send(method,args);
    assert.ok(!result.error,method+' '+JSON.stringify(result.error));
  };
  let blocked=0;
  const wait=async code=>{
    for (const end=Date.now()+20000;Date.now()<end;await sleep(65)) {
      assert.deepEqual(b.problems,[]);
      const result=await b.evaluate(code);
      if (result) return result;
    }
    throw Error('Waiting for '+code);
  };
  const tap=async name=>{
    await sleep(180);
    const point=await wait('combatMeter.point("'+name+'")');
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    assert.equal(await b.evaluate('combatMeter.done'),true,name);
  };
  try {
    b.on(({method,params})=>{
      if (method!=='Fetch.requestPaused') return;
      const local=params.request.method==='GET' && params.request.url.startsWith(site.base+'/');
      if (!local) blocked++;
      void b.send(local?'Fetch.continueRequest':'Fetch.failRequest',
        {requestId:params.requestId,...(local?{}:{errorReason:'BlockedByClient'})}).catch(()=>{});
    });
    await send('Network.setBlockedURLs',{urls:['https://*','wss://*','ws://*']});
    await send('Fetch.enable',{patterns:[{urlPattern:'http://*'}]});
    await send('Emulation.setCPUThrottlingRate',{rate:cpu});
    await send('Page.navigate',{url:site.base+'/command'});
    await wait("!document.querySelector('#boot') && !!document.querySelector('.lf-guest')");
    assert.equal(await b.evaluate('devicePixelRatio'),dpr);
    await b.evaluate('('+setup+')('+JSON.stringify(types)+');('+installTactics+')('+(visitors===2)+');('+installLife+')();('+installRaid+')();');
    await wait("!!document.querySelector('.voyage[data-mode=command] [data-k=tab-fleet]')");
    await b.evaluate('('+installMeter+')('+rtt+(diagnostics?','+installDiagnostics:'')+')');
    for (let lap=0;lap<=laps;lap++) {
      if (lap===1) await b.evaluate('combatMeter.start()');
      if (lap) await b.evaluate('combatMeter.reset()');
      await tap(lap?'rejoin':'enter');
      await tap('surface');
      await tap('orbit');
      await b.evaluate('fixture.away(false)');
      await wait("!document.querySelector('[data-k=home-alarm]')");
      await tap('select');
      await tap('lock');
      for (const signal of ['alarm','counter','incoming'])
        assert.equal(await b.evaluate('combatMeter.signal("'+signal+'")'),true,signal);
      await tap('compare');
      await tap('home');
      await sleep(1200);
    }
    const {frames,touches,signals,reads,sizes,orders,jobs}=await b.evaluate('combatMeter.stop()');
    assert.deepEqual(b.problems,[]);
    assert.equal(blocked,0);
    assert.equal(touches.length,7*laps);
    assert.equal(signals.length,3*laps);
    assert.equal(reads.length,laps);
    for (const scan of reads) {
      assert.ok(Object.values(scan.counts).every(n=>n>0),'Expected fresh detail reads on every rejoin');
      if (visitors===2) assert.ok(scan.counts.fleet===3 && scan.counts.player===3 && scan.counts.substation===1,
        'Both visitors and the defender need fresh readings, with a single shared station check');
      assert.ok(Number.isFinite(scan.releaseToAlarm),'Missing home alarm at rejoin');
    }
    for (const phase of ['counter','intercept','incoming','homeAlert','orbitAlert','surface'])
      assert.ok(frames.some(r=>r.phase===phase),phase);
    return {dist,chrome:b.version,gl:GL,view,deviceScaleFactor:dpr,cpu,laps,warmup:1,sizes,
      safety:{localGetOnly:true,blocked,orders,jobs,audio:false},
      ...(diagnostics && {diagnostics:diagnosticReport(frames,touches)}),
      units:'[p50,p95,max] in ms, except draw calls and triangles. Frame end is CPU submission, excluding presentation.',
      touch:'Pointerup timestamp to first draw with intended state = dispatch + click promotion + handler + frame. Press is separate pointerdown handling.',
      overall:touchStats(touches),byTouch:group(touches,'action',touchStats),
      rejoinReads:{rttMs:rtt,visitors,scope:'Detail GETs started from Fleet click to first fresh roster draw, excluding warmup. Duplicate times overlap.',
        span:stats(reads,'span'),releaseToAlarm:stats(reads,'releaseToAlarm'),freshBeforeControls:true,
        laps:reads},
      fixtureToFrame:group(signals,'action',timing),frames:frameStats(frames),byPhase:group(frames,'phase',frameStats)};
  } catch (error) {
    const state=await b.evaluate('window.combatMeter?.state()',1000).catch(()=>undefined);
    if (state) console.error('Last combat state',state,b.problems);
    throw error;
  } finally {await b.close();}
}
const site=await serveSite();
try {
  assert.equal(new URL(site.base).hostname,'127.0.0.1');
  console.log(JSON.stringify(await run(site),(_,v)=>typeof v==='number'?Number(v.toFixed(2)):v));
} finally {await site.close();}
