/* STUDIO_DIST=dist STUDIO_FONT_MS=500 STUDIO_CPU_THROTTLE=4 node scripts/studio/helionArrival.mjs
 * Compare existing builds in alternating order with STUDIO_DIST=before/dist:after/dist
 * and STUDIO_LAPS=3. Each run starts directly on /live in a new Chrome profile.
 * STUDIO_FONT_MS holds the boot font promises. STUDIO_FONT_NETWORK_MS
 * can separately delay the actual font files to test swapping typefaces.
 * STUDIO_DIAGNOSTICS=1 observes existing boot idle work and adds nested CPU
 * timings, per-hull fittings and geometry readiness for three selected draws.
 * Compare instrumented runs separately. No GPU queries, readbacks or fences.
 */
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {delimiter,join} from 'node:path';
import {GL,openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';

// Injected only for diagnostic runs. Start before setScreen, fixture emit or
// wallet dispatch. With a delayed command, discard intervening loading draws.
function installDiagnostics(engine,marks) {
  const now=()=>performance.now(), frames={}, renderer=engine.renderer, gl=renderer.getContext();
  let phase, active, frameAt, screen;
  function begin(target) {
    phase={target,at:marks[target==='command'?'snapshot':'switch'] ?? now(),beforeUpdate:{}};
    active=phase.beforeUpdate;
  }
  function wrap(obj,key,fn) {
    const original=obj[key];
    if (typeof original!=='function') throw Error('Missing arrival diagnostic hook '+key);
    obj[key]=fn(original);
  }
  function time(obj,key,label=key,count=false) {
    wrap(obj,key,fn=>function() {
      if (!active) return fn.apply(this,arguments);
      const row=active,t=now();
      try {return fn.apply(this,arguments);}
      finally {
        const ms=now()-t;
        row[label+'Ms']=(row[label+'Ms'] || 0)+ms;
        if (count) row[label+'Count']=(row[label+'Count'] || 0)+1;
        if (key==='fit') (row.fits??=[]).push({type:arguments[0],ms});
      }
    });
  }
  // Observe only idle callbacks that the client actually requests. Merely
  // probing for free time with our own callback could alter the schedule.
  const bootIdle={requests:0,calls:0,ms:0,samples:[]};
  if (window.requestIdleCallback) wrap(window,'requestIdleCallback',request=>function(callback,options) {
    if (screen) return request.apply(window,arguments);
    bootIdle.requests++;
    return request.call(window,deadline=>{
      if (screen) return callback(deadline);
      const budgetMs=deadline.timeRemaining(),start=now();
      try {return callback(deadline);}
      finally {
        const ms=now()-start;
        bootIdle.ms+=ms;
        if (++bootIdle.calls<=20) bootIdle.samples.push({start,budgetMs,ms});
      }
    },options);
  });
  for (const key of ['createTexture','createBuffer','createProgram']) wrap(gl,key,fn=>function(){
    if (active) active[key]=(active[key] || 0)+1;
    return fn.apply(this,arguments);
  });
  for (const key of ['texImage2D','texSubImage2D','generateMipmap']) time(gl,key,'textureUpload',true);
  for (const key of ['compileShader','linkProgram','getProgramParameter']) time(gl,key,key,true);
  // Measure the outer scene render once, excluding later full-screen passes.
  const observed=new WeakSet();
  let inside=false;
  wrap(renderer,'render',fn=>function(scene) {
    if (!active || inside || scene!==screen?.scene) return fn.apply(this,arguments);
    // The ship's finish is installed after fit(). Its first material hook
    // bakes the shared texture on the CPU before the GL upload.
    for (const {body} of screen.world.pool.values()) {
      const material=body.material;
      if (observed.has(material)) continue;
      observed.add(material);
      time(material,'onBeforeCompile','hullMaterial',true);
    }
    inside=true;
    const t=now();
    try {return fn.apply(this,arguments);}
    finally {active.sceneMs=now()-t;inside=false;}
  });
  wrap(engine,'setScreen',fn=>function(s) {
    screen=s;
    for (const key of ['enter','sync','paint','frame']) time(s,key,key==='frame'?'hudLayout':key);
    for (const key of ['show','surface','coast','fit','backdrop','release','update'])
      time(s.world,key,key==='update'?'worldUpdate':key,key==='fit');
    wrap(s,'update',update=>function() {
      if (!phase) return update.apply(this,arguments);
      frameAt=now();
      active={};
      try {return update.apply(this,arguments);}
      finally {active.updateMs=now()-frameAt;}
    });
    begin('firstLive');
    return fn.apply(this,arguments);
  });
  time(engine,'draw');
  return {
    begin,
    dispatched(){phase.dispatchMs=now()-phase.at;},
    submitted(end) {
      if (!phase) return;
      if (marks[phase.target]===end) {
        const {render,memory,programs}=renderer.info;
        const hulls=screen.world.pool;
        let ready=0;
        for (const {body} of hulls.values()) if (body?.geometry?.attributes.position?.count) ready++;
        frames[phase.target]={...phase,toUpdateMs:frameAt-phase.at,frameMs:end-frameAt,frame:active,
          hulls:{active:hulls.size,ready},
          calls:render.calls,triangles:render.triangles,geometries:memory.geometries,
          textures:memory.textures,programs:programs?.length};
        phase=undefined;
      }
      active=undefined;
    },
    report(){
      if (!frames.firstLive || !frames.command || !frames.nextDraw) throw Error('Incomplete arrival diagnostics');
      const images=performance.getEntriesByType('resource')
        .filter(r=>/\/img\/(observatory|homeworld|last-light)\.webp$/.test(r.name))
        .map(r=>({name:r.name.split('/').pop(),start:r.startTime,end:r.responseEnd,bytes:r.encodedBodySize}));
      return {bootIdle,frames,images};
    },
  };
}

// Installed before the entry module. Keep the real screen, startup, wallet
// selection events, touch handling and frame loop. There is no stored vault.
function install(catalogue,setup,tactics,delay,diagnose) {
  localStorage.setItem('structs.muted','1');
  localStorage.setItem('structs.pow','{"enabled":false,"autoSubmit":false}');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register=async()=>{};
  const now=()=>performance.now();
  const key=k=>document.querySelector('.voyage [data-k="'+k+'"]');
  const marks={}, counts={fonts:0,fontFailures:0,waitingFrames:0,staleFrames:0,oldGuardFrames:0,
    oldGuardClicks:0,orders:0,signatures:0,writes:0};
  const load=document.fonts.load.bind(document.fonts);
  document.fonts.load=(font,...args)=>{
    if (!/DC (Display|Text)/.test(font)) return load(font,...args);
    counts.fonts++;
    marks.fontStart??=now();
    const native=load(font,...args).then(v=>{marks.fontNative=now();return v;},
      error=>{marks.fontNative=now();counts.fontFailures++;throw error;});
    const settled=delay?Promise.allSettled([native,new Promise(r=>setTimeout(r,delay))]).then(()=>native):native;
    return settled.finally(()=>{marks.fontSettled=now();});
  };
  function point(k) {
    const el=key(k);
    if (!el || el.disabled) return;
    const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
    if (r.width && r.height && el.contains(document.elementFromPoint(x,y))) return {x,y};
  }
  const meter=window.arrival={point,marks};
  Object.defineProperty(window,'__structs',{configurable:true,set(x) {
    Object.defineProperty(window,'__structs',{configurable:true,writable:true,value:x});
    const {wallet,engine,empire,store,txq,pow,live}=x;
    marks.client=now();
    // Stage the normal Studio formation now, then withhold the quiet colony
    // until the first loading frame. Don't navigate via /command or a menu.
    setup(catalogue,true);
    const f=window.fixture, a=f.p;
    a.account=0;
    tactics();
    f.home(false);
    empire.players.delete(a.playerId);
    const world=f.target.Planet, owner=store.players.get(world.owner);
    const second={...a,playerId:owner.id,name:owner.name,address:'fixture-other',account:1,
      guildId:owner.guildId,substationId:'',planetId:world.id,planet:f.target,
      fleetId:owner.fleetId,fleet:store.fleets.get(owner.fleetId),ore:8,structs:new Map()};
    for (const [id,hull] of f.foes) if (hull.owner===second.playerId)
      second.structs.set(id,{...a.structs.get('5-'+hull.typeId),...hull});
    const accounts=[a,second].map(p=>({playerId:p.playerId,label:p.name,address:p.address,index:p.account}));
    Object.defineProperties(wallet,{accounts:{value:accounts},unlocked:{value:true},state:{value:'unlocked'}});
    wallet.key=()=>{counts.signatures++;throw Error('No signing in arrival probe');};
    txq.enqueue=()=>{counts.orders++;throw Error('No orders in arrival probe');};
    const read=window.fetch;
    window.fetch=(r,init)=>{
      if ((init?.method || r.method || 'GET')!=='GET') counts.writes++;
      return read(r,init);
    };
    const boot=document.getElementById('boot');
    const observer=new MutationObserver(()=>{
      if (boot.classList.contains('done')) {marks.bootDone=now();observer.disconnect();}
    });
    observer.observe(boot,{attributes:true,attributeFilter:['class']});
    const diagnostic=diagnose?.(engine,marks);
    const start=engine.start, draw=engine.draw;
    engine.start=function(){marks.loop=now();return start.call(this);};
    const matches=(s,p)=>s.p===p && empire.commander===p && s.root.dataset.mode==='command' &&
      key('pilot')?.querySelector('strong')?.textContent===p.name && point('play-defend') && point('tab-fleet');
    engine.draw=function(s,dt) {
      draw.call(this,s,dt);
      const end=now();
      if (s!==x.screens().live || !s.active) return;
      marks.firstLive??=end;
      if (marks.loading===undefined && marks.bootDone!==undefined) {
        if (s.p || s.id!==a.playerId || point('play-defend')) throw Error('Expected the matching pilot to be loading');
        marks.loading=end;
        setTimeout(()=>{
          marks.snapshotCooldown=Math.max(0,s.next-Date.now());
          empire.players.set(a.playerId,a);
          marks.snapshot=now();
          diagnostic?.begin('command');
          f.touch();
          diagnostic?.dispatched();
        },20);
      }
      if (marks.snapshot!==undefined && marks.command===undefined) {
        if (matches(s,a)) marks.command=end;
        else counts.waitingFrames++;
      }
      if (marks.fleetUp!==undefined && marks.fleet===undefined &&
          s.field?.yard==='fleet' && s.world.pool.has('5-4') && point('pin-5-4')) marks.fleet=end;
      if (marks.switch!==undefined && marks.switched===undefined) {
        if (s.p===a) counts.staleFrames++;
        if (key('commit-defend')?.disabled===false) counts.oldGuardFrames++;
        if (matches(s,second) && !s.field && !key('commit-defend')) marks.switched=end;
        marks.nextDraw??=end;
      }
      diagnostic?.submitted(end);
    };
    // Hold an enabled Assign guard across an actual wallet change. Release
    // after one draw, even if the old control is still on screen.
    document.addEventListener('pointerdown',ev=>{
      if (!ev.isTrusted || ev.pointerType!=='touch' || !key('commit-defend')?.contains(ev.target)) return;
      const s=x.screens().live;
      if (s.p!==a || s.field?.phase!=='guard' || key('commit-defend').disabled || marks.switch!==undefined)
        throw Error('Unexpected guard press');
      second.readHeight=live.height;
      second.readAt=live.lastBlockAt=Date.now();
      empire.players.set(second.playerId,second);
      marks.switchCooldown=Math.max(0,s.next-Date.now());
      marks.switch=now();
      diagnostic?.begin('nextDraw');
      wallet.setActive(second.account);
      diagnostic?.dispatched();
    },true);
    document.addEventListener('pointerup',ev=>{
      if (!ev.isTrusted || ev.pointerType!=='touch') return;
      if (marks.switch!==undefined) marks.guardUp=ev.timeStamp;
      else if (key('tab-fleet')?.contains(ev.target)) marks.fleetUp=ev.timeStamp;
    },true);
    document.addEventListener('click',ev=>{
      if (marks.switch!==undefined && ev.target.closest('[data-k="commit-defend"]')) counts.oldGuardClicks++;
    },true);
    meter.finish=()=>{
      const s=x.screens().live;
      if (location.pathname!=='/live' || !matches(s,second) || s.pending || s.field || s.station || s.panel ||
          document.querySelector('.confirm-back,[data-k="commit-defend"]') || !txq.paused || pow.settings.enabled ||
          txq.jobs.length || f.orders.length || window.AudioContext || window.webkitAudioContext)
        throw Error('Unsafe or incomplete handoff');
      for (const name of ['voyage','helionField']) {
        const row=performance.getEntriesByType('resource').find(r=>r.name.includes('/assets/'+name+'-') && r.name.endsWith('.js'));
        if (row) {marks[name+'Start']=row.startTime;marks[name+'End']=row.responseEnd;}
      }
      return {marks,counts,diagnostics:diagnostic?.report()};
    };
    marks.fixtureMs=now()-marks.client;
  }});
}

const {STUDIO_DIST,STUDIO_URL,STUDIO_DPR='3',STUDIO_CPU_THROTTLE='1',STUDIO_FONT_MS='500',STUDIO_LAPS='1'}=process.env;
const diagnostics=process.env.STUDIO_DIAGNOSTICS==='1';
const network=Number(process.env.STUDIO_FONT_NETWORK_MS ?? 0);
assert.ok(Number.isInteger(network) && network>=0 && network<=3000,'Invalid font delay');
const builds=STUDIO_DIST?.split(delimiter);
assert.ok(!STUDIO_URL && builds?.length<=2 && builds.every(dir=>dir && existsSync(join(dir,'index.html'))),
  'Use STUDIO_DIST with one or two existing builds and unset STUDIO_URL');
const font=Number(STUDIO_FONT_MS),laps=Number(STUDIO_LAPS),cpu=Number(STUDIO_CPU_THROTTLE),dpr=Number(STUDIO_DPR);
assert.ok(Number.isInteger(font) && font>=0 && font<=2000 && [1,2,3].includes(dpr) && cpu>=1 && cpu<=20 &&
  Number.isInteger(laps) && laps>=1 && laps<=10,'Invalid arrival settings');
const view={w:390,h:844,mobile:true,dpr};
process.env.STUDIO_SILENT='1';
async function run(site) {
  assert.equal(new URL(site.base).hostname,'127.0.0.1');
  const b=await openBrowser(view,{siteBase:site.base,reducedMotion:false,
    flags:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    init:`(${offline})();(${install})(${JSON.stringify(types)},${setup},${installTactics},${font}${diagnostics?','+installDiagnostics:''});`});
  const send=async(method,args)=>{
    const result=await b.send(method,args);
    assert.ok(!result.error,method+' failed');
  };
  let blocked=0,fontsHeld=0;
  const wait=async(expr,label)=>{
    for (const end=Date.now()+30000;Date.now()<end;await sleep(40)) {
      assert.equal(b.problems.length,0,'Browser error during '+label);
      const result=await b.evaluate('window.arrival && ('+expr+')');
      if (result) return result;
    }
    throw Error('Timed out during '+label);
  };
  const up=()=>send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  const tap=async(k,hold=false)=>{
    const point=await wait('arrival.point("'+k+'")',k);
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    if (!hold) await up();
  };
  try {
    b.on(({method,params})=>{
      if (method!=='Fetch.requestPaused') return;
      const allow=params.request.method==='GET' && params.request.url.startsWith(site.base+'/');
      if (!allow) blocked++;
      const hold=allow && network && params.request.url.startsWith(site.base+'/fonts/');
      if (hold) fontsHeld++;
      void (hold?sleep(network):Promise.resolve()).then(()=>b.send(allow?'Fetch.continueRequest':'Fetch.failRequest',
        {requestId:params.requestId,...(allow?{}:{errorReason:'BlockedByClient'})})).catch(()=>{});
    });
    await send('Network.setBlockedURLs',{urls:['https://*','wss://*','ws://*']});
    await send('Fetch.enable',{patterns:[{urlPattern:'http://*'}]});
    await send('Network.setCacheDisabled',{cacheDisabled:true});
    await send('Page.navigate',{url:site.base+'/live'});
    await wait('arrival.marks.command','first command frame');
    assert.equal(await b.evaluate('devicePixelRatio'),dpr);
    await tap('tab-fleet');
    await wait('arrival.marks.fleet','fleet frame');
    await tap('pin-5-4');
    await tap('order-guard');
    await wait("!!document.querySelector('.voyage[data-field=guard] [data-k=pin-5-1][data-state=ready]')",'guard target');
    await tap('pin-5-1');
    await tap('commit-defend',true);
    await wait('arrival.marks.nextDraw','first frame after control changed');
    await up();
    await wait('arrival.marks.switched','second commander');
    await sleep(Math.max(550,font));
    if (network) {
      assert.ok(fontsHeld,'No font file was delayed');
      await wait('arrival.marks.fontSettled && document.fonts.status==="loaded"','late font');
      await wait('arrival.point("tab-fleet") && document.documentElement.scrollWidth<=innerWidth','controls after font swap');
    }
    const {marks:m,counts:c,diagnostics:detail}=await b.evaluate('arrival.finish()');
    assert.equal(b.problems.length+blocked+c.orders+c.signatures+c.writes+c.fontFailures,0,'Failed isolation or runtime check');
    for (const k of ['client','loop','bootDone','firstLive','snapshot','command','fleetUp','fleet','switch','switched'])
      assert.ok(Number.isFinite(m[k]),'Missing '+k);
    assert.ok(m.switched>=m.nextDraw && m.command>=m.snapshot && m.fleet>=m.fleetUp);
    return {chrome:b.version,marks:m,counts:c,diagnostics:detail,ms:{
      navigationToLive:m.firstLive,navigationToCommand:m.command,
      snapshotToCommand:m.command-m.snapshot,fleetReleaseToFrame:m.fleet-m.fleetUp,
      switchToCommand:m.switched-m.switch,switchToNextDraw:m.nextDraw-m.switch,
      ...(c.fonts && {fontPromiseSpan:m.fontSettled-m.fontStart,loopAfterFonts:m.loop-m.fontSettled}),
      ...(m.voyageStart!==undefined && c.fonts && {voyageStartAfterFonts:m.voyageStart-m.fontSettled}),
    }};
  } finally {await b.close();}
}

const samples=builds.map(()=>[]);
for (let lap=0;lap<laps;lap++) {
  const order=[...builds.keys()];
  if (lap%2) order.reverse();
  for (const i of order) {
    process.env.STUDIO_DIST=builds[i];
    const site=await serveSite();
    try {samples[i].push(await run(site));} finally {await site.close();}
  }
}
const medians=samples.map(rows=>Object.fromEntries(Object.keys(rows[0].ms).map(k=>{
  const values=rows.map(row=>row.ms[k]).sort((a,b)=>a-b);
  return [k,(values[Math.floor((laps-1)/2)]+values[Math.floor(laps/2)])/2];
})));
const delta=builds.length===2?Object.fromEntries(Object.keys(medians[0]).filter(k=>k in medians[1])
  .map(k=>[k,medians[1][k]-medians[0][k]])):undefined;
console.log(JSON.stringify({view,gl:GL,cpu,laps,fontPromiseFloorMs:font,fontNetworkMs:network,medians,secondMinusFirstMs:delta,
  ...(diagnostics && {diagnosticScope:'Instrumented CPU wall ms. bootIdle observes app callbacks before setScreen, sampling the first 20. firstLive starts at setScreen, command at snapshot, nextDraw at wallet switch. toUpdateMs includes dispatch and intervening draws. Frame and method times are nested. Hull readiness counts active models with CPU geometry after submission. GL times cover API calls only. Image times are navigation-relative network timings.'}),
  scope:'Cold /live per profile. Separate delays for boot promises and font files. Synthetic snapshot 20 ms after first unobscured loading draw. Frame end is CPU submission, excluding display. Negative offsets precede font settlement.',
  safety:'Loopback GET only. Queue paused, no keys, orders, workers or audio. Guard held across wallet switch until at least one draw.',
  samples},(_,v)=>typeof v==='number'?Number(v.toFixed(2)):v));
