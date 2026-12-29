/* STUDIO_DIST=dist (or before/dist:after/dist) node scripts/studio/helionHandoff.mjs
 * Two round trips per fresh profile. Times are CPU submission, not presentation.
 * The first row starts at navigation, subsequent rows at touch release or Back. */
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {delimiter,join} from 'node:path';
import {GL,openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';

function install(catalogue,setup,tactics) {
  localStorage.setItem('structs.muted','1');
  localStorage.setItem('structs.pow','{"enabled":false,"autoSubmit":false}');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register=async()=>{};
  const now=()=>performance.now(), $=s=>document.querySelector(s);
  const bridge='.helion .hl-live[aria-label="My bridge"]';
  function point(sel=bridge) {
    const el=$(sel);
    if (!el || el.disabled) return;
    const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
    if (r.width && r.height && el.contains(document.elementFromPoint(x,y))) return {x,y};
  }
  const rows=[],uploads=[],meter=window.handoff={rows,point};
  const sky=image=>/\/img\/homeworld\.webp$/.test(image?.currentSrc || image?.src || '');
  Object.defineProperty(window,'__structs',{configurable:true,set(x) {
    Object.defineProperty(window,'__structs',{configurable:true,writable:true,value:x});
    const {wallet,engine,empire,txq,pow}=x;
    setup(catalogue,true);
    const f=window.fixture,p=f.p;
    p.account=0;
    tactics();
    // A wounded guard keeps its marker in a crowded portrait harbor.
    p.structs.get('5-1').defenders=['5-4'];
    Object.assign(p.structs.get('5-4'),{health:1,protectedStructIndex:1});
    f.home(false);
    const acct={playerId:p.playerId,label:p.name,address:p.address,index:p.account};
    Object.defineProperties(wallet,{accounts:{value:[acct]},unlocked:{value:true},state:{value:'unlocked'}});
    let writes=0;
    wallet.key=txq.enqueue=()=>{writes++;throw Error('Unexpected order or signature');};
    const read=window.fetch;
    window.fetch=(r,init)=>{
      if ((init?.method || r.method || 'GET')!=='GET') writes++;
      return read(r,init);
    };
    const {renderer,draw}=engine, gl=renderer.getContext();
    for (const key of ['texImage2D','texSubImage2D']) {
      const call=gl[key];
      gl[key]=function() {
        if (!sky(arguments[arguments.length-1])) return call.apply(this,arguments);
        const t=now();
        try {return call.apply(this,arguments);}
        finally {uploads.push({key,atMs:t,cpuMs:now()-t});}
      };
    }
    let phase;
    function begin(view,at=now()) {phase={view,at,cpu:[]};}
    begin('title',0);
    document.addEventListener('pointerup',ev=>{
      if (ev.isTrusted && ev.target.closest(bridge)) {begin('home',ev.timeStamp);f.touch();}
    },true);
    meter.back=()=>{begin('title');history.back();};
    engine.draw=function(s,dt) {
      const t=now();
      draw.call(this,s,dt);
      const end=now(),home=phase?.view==='home';
      if (!phase || s!==x.screens()[home?'live':'helion']) return;
      if (home && (!s.active || s.p!==p || s.root.dataset.mode!=='command' || !s.world.bay.root.visible)) return;
      const {view,at,cpu}=phase, ms=end-at;
      cpu.push(end-t);
      phase.firstMs??=ms;
      const map=home?s.world.art:s.scene.background, a=innerWidth/innerHeight;
      const crop=home?(a>1?.78:1):.89, rx=Math.min(1,a/1.78*crop),ry=Math.min(crop,1.78/a);
      const want=[rx,ry,(1-rx)*.97,(1-ry)*(home?.13:.98)];
      const got=[map.repeat.x,map.repeat.y,map.offset.x,map.offset.y];
      if (got.some((v,i)=>!Number.isFinite(v) || Math.abs(v-want[i])>1e-6))
        throw Error(view+' crop '+got+' expected '+want);
      const pin=$('.voyage [data-k=pin-5-4]');
      if (wallet.active?.playerId!==p.playerId || !location.pathname.endsWith(home?'/live':'/helion')) return;
      if (home && (empire.commander!==p || $('.voyage [data-k=pilot] strong')?.textContent!==p.name ||
          s.root.dataset.lens!=='home' || !s.world.pool.get('5-4')?.root.visible ||
          pin?.querySelector('span')?.textContent!=='Skylight' || !pin.offsetWidth)) return;
      if (phase.readyMs===undefined && !$('#boot:not(.done)') && point(home?'.voyage [data-k=play-defend]':bridge))
        phase.readyMs=ms;
      if (cpu.length<12 || phase.readyMs===undefined || !sky(map.image) || !map.image.width || !uploads.length) return;
      const {render,memory,programs}=renderer.info;
      rows.push({view,firstMs:phase.firstMs,readyMs:phase.readyMs,settledMs:ms,draws:cpu.length,
        firstCpuMs:cpu[0],peakCpuMs:Math.max(...cpu),last10CpuMs:cpu.slice(-10).reduce((a,b)=>a+b)/10,
        calls:render.calls,triangles:render.triangles,textures:memory.textures,programs:programs?.length,
        uploads:uploads.length,crop:got});
      phase=null;
    };
    meter.finish=()=>{
      if (writes || !txq.paused || pow.settings.enabled || txq.jobs.length || f.orders.length ||
          window.AudioContext || window.webkitAudioContext || !point()) throw Error('Unsafe or incomplete handoff');
      return {rows,uploads,writes};
    };
  }});
}

const {STUDIO_DIST,STUDIO_URL,STUDIO_DPR='3',STUDIO_CPU_THROTTLE='1'}=process.env;
const builds=STUDIO_DIST?.split(delimiter),view={w:390,h:844,mobile:true,dpr:Number(STUDIO_DPR)};
assert.ok(!STUDIO_URL && builds?.length<=2 && builds.every(dir=>dir && existsSync(join(dir,'index.html'))),
  'Use STUDIO_DIST with one or two existing builds and unset STUDIO_URL');
process.env.STUDIO_SILENT='1';
async function run(site) {
  assert.equal(new URL(site.base).hostname,'127.0.0.1');
  const b=await openBrowser(view,{siteBase:site.base,reducedMotion:false,
    flags:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    init:'('+offline+')();('+install+')('+JSON.stringify(types)+','+setup+','+installTactics+');'});
  const send=async(method,args)=>assert.ok(!(await b.send(method,args)).error,method+' failed');
  let blocked=0;
  async function wait(expr) {
    for (const end=Date.now()+30000;Date.now()<end;await sleep(40)) {
      assert.deepEqual(b.problems,[]);
      const result=await b.evaluate('window.handoff && ('+expr+')');
      if (result) return result;
    }
    throw Error('Timed out waiting for '+expr);
  }
  try {
    b.on(({method,params})=>{
      if (method!=='Fetch.requestPaused') return;
      const allow=params.request.method==='GET' && params.request.url.startsWith(site.base+'/');
      if (!allow) blocked++;
      void b.send(allow?'Fetch.continueRequest':'Fetch.failRequest',
        {requestId:params.requestId,...(allow?{}:{errorReason:'BlockedByClient'})}).catch(()=>{});
    });
    await send('Network.setBlockedURLs',{urls:['https://*','wss://*','ws://*']});
    await send('Fetch.enable',{patterns:[{urlPattern:'http://*'}]});
    await send('Page.navigate',{url:site.base+'/helion'});
    await wait('handoff.rows.length===1');
    for (const n of [2,4]) {
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[await wait('handoff.point()')]});
      await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await wait('handoff.rows.length==='+n);
      await b.evaluate('handoff.back()');
      await wait('handoff.rows.length==='+(n+1));
    }
    const result=await b.evaluate('handoff.finish()');
    assert.equal(b.problems.length+blocked,0,'Failed isolation or runtime check');
    return result;
  } finally {await b.close();}
}
const samples=[];
for (const dir of builds) {
  process.env.STUDIO_DIST=dir;
  const site=await serveSite();
  try {samples.push(await run(site));} finally {await site.close();}
}
console.log(JSON.stringify({view,gl:GL,cpu:Number(STUDIO_CPU_THROTTLE),samples},
  (_,v)=>typeof v==='number'?Number(v.toFixed(2)):v));
