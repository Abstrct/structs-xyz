/** Optional instrumentation for a disposable offline session. No player data,
 * shader sources, resource URLs or raw traces go into the profile. The wrappers
 * cost time, so use identical flags for both sides of a comparison. */
export function attachProfile() {
  const {engine,screens,txq}=window.__structs;
  const live=screens().live;
  if (!txq.paused || !window.fixture || !live.active) throw Error('Need the isolated commander');
  const gl=engine.renderer.getContext(),meter=window.endurance;
  const phases=meter.profile={};
  // Only the first Fleet visit. A blank scan can be responsive while
  // a lock still has to wait for fresh defenders. Compare both frames.
  let entered,locking;
  const arrival=meter.arrival={};
  const since=t=>Math.round((performance.now()-t)*10)/10;
  document.addEventListener('click',e=>{
    if (meter.phase!=='orbit') return;
    const id=e.target.closest('[data-k]')?.dataset.k;
    if (id==='tab-fleet') entered??=performance.now();
    if (id==='pin-5-89') locking??=performance.now();
  },true);
  // Summaries by phase hide one-time setup. Keep the eight most expensive
  // frames per phase with counters since the previous draw. Timings can
  // nest (layout in paint in update, map preparation in draw).
  let frame={};
  function add(key,n) { frame[key]=(frame[key] || 0)+n; }
  function current() {
    return phases[meter.phase]??={
      updates:[],draws:[],paint:[],calls:[],tris:[],bufferBytes:0,subBytes:0,
      newBuffers:0,newPrograms:0,pinWrites:0,worldBuilds:0,storageReads:0,slowest:[],
    };
  }
  // Count geometry uploads, including WebGL2's optional element offset
  // and count. A length of zero means the remainder of the typed array.
  function bytes(src,offset=0,length=0) {
    if (typeof src==='number') return src;
    if (!src) return 0;
    const stride=src.BYTES_PER_ELEMENT || 1;
    return length ? stride*length : src.byteLength-stride*offset;
  }
  function count(host,key,record) {
    const fn=host[key];
    if (typeof fn!=='function') throw Error('No profile hook for '+key);
    host[key]=function(...args) {
      record(current(),args);
      return fn.apply(this,args);
    };
  }
  count(gl,'bufferData',(r,a)=>r.bufferBytes+=bytes(a[1],a[3],a[4]));
  count(gl,'bufferSubData',(r,a)=>r.subBytes+=bytes(a[2],a[3],a[4]));
  count(gl,'createBuffer',r=>{r.newBuffers++;add('buffers',1);});
  count(gl,'createProgram',r=>{r.newPrograms++;add('programs',1);});
  count(live.world,'fit',r=>{r.worldBuilds++;add('hulls',1);});
  count(Storage.prototype,'getItem',r=>r.storageReads++);
  let depth=0;
  function time(host,key,metric) {
    const fn=host[key];
    if (typeof fn!=='function') throw Error('No timing hook for '+key);
    host[key]=function(...args) {
      const r=current(),begin=performance.now();
      // A tap can repaint before the frame loop starts. Count every
      // outermost call since the previous draw exactly once.
      depth++;
      let value;
      try {value=fn.apply(this,args);} finally {depth--;}
      const ms=performance.now()-begin;
      if (!depth) add('elapsed',ms);
      if (r[metric]) r[metric].push(ms);
      add(metric,ms);
      if (metric==='draws') {
        const {calls,triangles}=engine.renderer.info.render;
        r.calls.push(calls);
        r.tris.push(triangles);
        if (entered!==undefined && arrival.lockMs===undefined && live.root.dataset.field==='raid') {
          arrival.firstDrawMs??=since(entered);
          if (arrival.targetsMs===undefined && live.dock.querySelector('.hr-strip') &&
              live.pins.querySelector('[data-k=pin-5-89]:not([hidden])')) arrival.targetsMs=since(entered);
          if (locking!==undefined && live.dock.querySelector('[data-k=commit-fire]:enabled')) arrival.lockMs=since(locking);
        }
        const elapsed=frame.elapsed;
        if (r.slowest.length<8 || elapsed>r.slowest.at(-1).elapsed) {
          r.slowest.push({...frame,elapsed,calls,triangles,at:begin-meter.started});
          r.slowest.sort((a,b)=>b.elapsed-a.elapsed);
          if (r.slowest.length>8) r.slowest.pop();
        }
        frame={};
      }
      return value;
    };
  }
  time(live,'update','updates');
  time(live,'pin','tap');
  time(live,'paint','paint');
  time(live,'frame','layout');
  time(live,'placePins','pins');
  time(live.world,'field','field');
  time(live.world,'show','overview');
  time(live.world,'globe','globe');
  time(live.world.scene,'onBeforeRender','prepare');
  time(engine.renderer,'compile','compile');
  time(engine.renderer,'initTexture','upload');
  time(engine,'draw','draws');
  // These writes can cause style work even on a stationary label.
  new MutationObserver(rows=>current().pinWrites+=rows.length).observe(live.pins,{
    attributes:true,subtree:true,attributeFilter:['style','hidden'],
  });
}

export function summarizeProfile() {
  const result={};
  const round=n=>Math.round(n*100)/100;
  for (const [name,row] of Object.entries(window.endurance.profile)) {
    const {updates,draws,paint,calls,tris,slowest,...totals}=row;
    function sample(values) {
      const n=values.length;
      if (!n) return {count:0};
      values.sort((a,b)=>a-b);
      return {count:n,mean:round(values.reduce((a,b)=>a+b,0)/n),p95:round(values[Math.floor(.95*n)]),max:round(values.at(-1))};
    }
    result[name]={...totals,slowest:slowest.map(frame=>Object.fromEntries(Object.entries(frame).map(([k,n])=>[k,round(n)]))),
      updateMs:sample(updates),submitMs:sample(draws),paintMs:sample(paint),
      drawCalls:sample(calls),triangles:sample(tris),
      bytesPerDraw:draws.length?round(row.subBytes/draws.length):0,
      pinWritesPerFrame:updates.length?round(row.pinWrites/updates.length):0};
  }
  return result;
}
