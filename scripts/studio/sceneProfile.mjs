/** Optional instrumentation for a disposable offline session. No player data,
 * shader sources, resource URLs or raw traces go into the profile. The wrappers
 * cost time, so use identical flags for both sides of a comparison. */
export function attachProfile() {
  const {engine,screens,txq}=window.__structs;
  const live=screens().live;
  if (!txq.paused || !window.fixture || !live.active) throw Error('Need the isolated commander');
  const gl=engine.renderer.getContext(),meter=window.endurance;
  const phases=meter.profile={};
  function current() {
    return phases[meter.phase]??={
      updates:[],draws:[],paint:[],calls:[],tris:[],bufferBytes:0,subBytes:0,
      newBuffers:0,newPrograms:0,pinWrites:0,worldBuilds:0,storageReads:0,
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
  count(gl,'createBuffer',r=>r.newBuffers++);
  count(gl,'createProgram',r=>r.newPrograms++);
  count(live.world,'fit',r=>r.worldBuilds++);
  count(Storage.prototype,'getItem',r=>r.storageReads++);
  function time(host,key,metric) {
    const fn=host[key];
    if (typeof fn!=='function') throw Error('No timing hook for '+key);
    host[key]=function(...args) {
      const r=current(),begin=performance.now();
      const value=fn.apply(this,args);
      r[metric].push(performance.now()-begin);
      if (metric==='draws') {
        const {calls,triangles}=engine.renderer.info.render;
        r.calls.push(calls);
        r.tris.push(triangles);
      }
      return value;
    };
  }
  time(live,'update','updates');
  time(live,'paint','paint');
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
    const {updates,draws,paint,calls,tris,...totals}=row;
    function sample(values) {
      const n=values.length;
      if (!n) return {count:0};
      values.sort((a,b)=>a-b);
      return {count:n,mean:round(values.reduce((a,b)=>a+b,0)/n),p95:round(values[Math.floor(.95*n)]),max:round(values.at(-1))};
    }
    result[name]={...totals,updateMs:sample(updates),submitMs:sample(draws),paintMs:sample(paint),
      drawCalls:sample(calls),triangles:sample(tris),
      bytesPerDraw:draws.length?round(row.subBytes/draws.length):0,
      pinWritesPerFrame:updates.length?round(row.pinWrites/updates.length):0};
  }
  return result;
}
