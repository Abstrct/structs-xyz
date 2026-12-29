/* STUDIO_DIST=dist STUDIO_CPU_THROTTLE=4 STUDIO_DPR=3 STUDIO_ROSTER_MS=40 node scripts/studio/helionRoster.mjs
 * A real /live scene in an isolated profile. Seed the disk cache, reconnect
 * against older paged responses, then reload with public roster reads held.
 * All times in ms. Draws end at CPU submission, not display presentation.
 * Sync timings can overlap (e.g. stringify inside the save callback).
 */
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {GL,openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';

function install(catalogue,setup,tactics,delay) {
  const warm=sessionStorage.getItem('roster-warm')==='1';
  const count=16000, batch=2000, marker=count-3, now=()=>performance.now();
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const check=(ok,msg)=>{if (!ok) throw Error(msg);};
  localStorage.setItem('structs.muted','1');
  localStorage.setItem('structs.pow','{"enabled":false,"autoSubmit":false}');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register=async()=>{};
  const probe=window.rosterProbe={warm,ready:false};
  const marks={}, draws=[], callbacks=[], tasks=[], times={};
  const pages={player:0,fleet:0,guild:0}, json={pageParse:[],cacheParse:[],cacheStringify:[]};
  let measuring=warm, start=0, lastDraw, lastCallback, violations=0, staleFrames=0, moves=0;
  let committed=false, published=false, locationId=warm?'2-300043':'';
  const mark=k=>{if (measuring) marks[k]??=now()-start;};
  const sample=(a,v)=>{if (measuring) a.push(v-start);};
  function frame() {
    lastCallback=now();
    sample(callbacks,lastCallback);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
    new PerformanceObserver(list=>{
      for (const e of list.getEntries()) if (measuring && e.startTime>=start) tasks.push(e.duration);
    }).observe({type:'longtask'});
  }

  // Observe only the existing roster key. Don't assume a particular value
  // format or read IDBRequest.result before the code under test does.
  const idb=IDBObjectStore.prototype, get=idb.get, put=idb.put;
  const result=Object.getOwnPropertyDescriptor(IDBRequest.prototype,'result').get;
  const key='roster\0galaxy-roster';
  idb.get=function(k) {
    const req=get.apply(this,arguments);
    if (warm && this.name==='kv' && k===key) {
      mark('get');
      Object.defineProperty(req,'result',{configurable:true,get(){
        mark('result');
        const t=now(), row=result.call(this);
        times.resultSync=now()-t;
        mark('resultEnd');
        return row;
      }});
    }
    return req;
  };
  idb.put=function(value) {
    if (this.name!=='kv' || value?.k!==key) return put.apply(this,arguments);
    mark('put');
    const t=now(), req=put.apply(this,arguments);
    if (measuring) times.putSync=now()-t;
    this.transaction.addEventListener('complete',()=>{mark('committed');committed=true;},{once:true});
    return req;
  };
  const parse=JSON.parse, stringify=JSON.stringify;
  JSON.parse=function(text) {
    if (!measuring || typeof text!=='string' || text.length<4096) return parse.apply(this,arguments);
    const t=now(), value=parse.apply(this,arguments), end=now();
    if (!warm && (value?.Player || value?.Fleet)) {
      json.pageParse.push(end-t);
      marks.lastPageParsed=end-start;
    } else if (warm && marks.resultEnd!==undefined && marks.hydrate===undefined) json.cacheParse.push(end-t);
    return value;
  };
  JSON.stringify=function() {
    if (!measuring || warm || !published || marks.put!==undefined) return stringify.apply(this,arguments);
    const t=now(), text=stringify.apply(this,arguments);
    if (text?.length>=4096) json.cacheStringify.push(now()-t);
    return text;
  };

  Object.defineProperty(window,'__structs',{configurable:true,set(x) {
    Object.defineProperty(window,'__structs',{configurable:true,writable:true,value:x});
    const {store,live,empire,engine,wallet,txq}=x;
    setup(catalogue,true);
    const f=window.fixture,p=f.p;
    p.account=0;
    tactics();
    f.home(false);
    Object.defineProperties(wallet,{unlocked:{value:true},state:{value:'unlocked'},
      accounts:{value:[{playerId:p.playerId,label:p.name,address:p.address,index:0}]}});
    wallet.key=txq.enqueue=()=>{violations++;throw Error('No signing or orders');};
    const pilots=[...store.players.values()], ships=[...store.fleets.values()];
    store.players.clear(); store.fleets.clear(); store.homeOf.clear();
    const pilot=i=>pilots[i] || {id:'1-'+(100000+i),index:String(100000+i),name:'Nacre '+i,
      guildId:'0-'+(i%32+1),guildRank:'1',substationId:'4-'+(200+i%32),planetId:'2-'+(300000+i),
      fleetId:'9-'+(200000+i),creator:'fixture'+String(i).padStart(38,'0'),
      primaryAddress:'fixture'+String(i).padStart(38,'0'),pfp:'',pfpClientRenderAttributes:'{"visor":2,"color":4}'};
    const fleet=i=>ships[i] || {id:'9-'+(200000+i),owner:'1-'+(100000+i),commandStruct:'5-'+(400000+i),
      status:i%9?'onStation':'away',locationId:'2-'+(300000+i+(i%9?0:1)),locationType:'planet',
      locationListForward:'',locationListBackward:'',space:['5-'+(500000+i),'','',''],air:['','','',''],
      land:['','','',''],water:['','','',''],spaceSlots:'4',airSlots:'4',landSlots:'4',waterSlots:'4'};
    const guilds=Array.from({length:32},(_,i)=>({id:'0-'+(i+1),index:String(i+1),name:'Far shore '+i,
      endpoint:'',entryRank:'1',owner:'1-'+(100032+i),entrySubstationId:'4-'+(200+i),joinInfusionMinimum:'0'}));
    // Encode before measurement. Retain only the response bytes on reconnect.
    const encode=value=>new TextEncoder().encode(stringify(value));
    const data={player:[],fleet:[],guild:[encode({Guild:guilds,pagination:{next_key:null}})]};
    if (!warm) for (let i=0;i<count;i+=batch) {
      const rows=fn=>Array.from({length:batch},(_,j)=>fn(i+j));
      const pagination={next_key:i+batch<count?btoa(String(i+batch)):null};
      data.player.push(encode({Player:rows(pilot),pagination}));
      data.fleet.push(encode({Fleet:rows(fleet),pagination}));
    }
    const prior=pilot(marker), updated={...prior,planetId:'2-900001',guildId:'0-31'};
    const current=()=>store.fleets.get(prior.fleetId)?.locationId===locationId &&
      store.players.get(prior.id)?.planetId===updated.planetId && store.players.get(prior.id)?.guildId===updated.guildId;
    function move(to) {
      locationId=to;
      const tx={hash:String(++moves).repeat(64),height:++live.height,time:Date.now(),events:[
        {type:'EventPlayer',data:updated},{type:'EventFleet',data:{...fleet(marker),status:'away',locationId:to}}]};
      for (const receive of [...live.txL]) receive(tx);
      check(current(),'Live movement missing');
      mark('move'+moves);
    }
    const read=window.fetch;
    window.fetch=async(request,init={})=>{
      if ((init.method || request.method || 'GET')!=='GET') {violations++;throw Error('Unexpected write');}
      const url=new URL(request.url || request,location.href);
      const kind=/^\/structs\/(player|fleet|guild)$/.exec(url.pathname)?.[1];
      if (!kind) return read(request,init);
      const signal=init.signal || request.signal;
      signal?.throwIfAborted();
      const offset=Number(atob(url.searchParams.get('pagination.key') || ''));
      if (measuring) pages[kind]++;
      if (warm && kind!=='guild') return new Promise((_,reject)=>{
        signal?.addEventListener('abort',()=>reject(signal.reason),{once:true});
      });
      const body=data[kind][offset/batch];
      check(body,'Invalid roster page');
      if (measuring && !warm) {
        if (kind==='fleet' && offset===batch) move('2-300042');
        if (kind==='fleet' && offset===count-batch) move('2-300043');
        await wait(delay);
        signal?.throwIfAborted();
      }
      return new Response(body,{headers:{'content-type':'application/json'}});
    };

    const clear=store.players.clear, hydrate=store.hydrate, index=store.index;
    // The old client clears the live maps. Newer builds stage a complete
    // replacement, keeping controls and movement events live between batches.
    if (index) store.index=function(...args){mark('reindex');return index.apply(this,args);};
    else store.players.clear=function(){mark('reindex');return clear.call(this);};
    store.hydrate=function(snapshot) {
      mark('hydrate');
      const t=now(), value=hydrate.call(this,snapshot);
      times.hydrateSync=now()-t;
      mark('hydrateReturn');
      return value;
    };
    store.onCore(()=>{mark('core');published=true;});
    const boot=engine.start, draw=engine.draw;
    engine.start=function() {
      live.state='live'; p.readAt=live.lastBlockAt=Date.now();
      empire.emit();
      return boot.call(this);
    };
    engine.draw=function(s,dt) {
      draw.call(this,s,dt);
      if (s!==x.screens().live || !s.active) return;
      lastDraw=now();
      sample(draws,lastDraw);
      mark('firstLive');
      if (published) mark('drawAfterCore');
      if (committed) mark('drawAfterCommit');
      if (s.p===p && s.root.dataset.mode==='command' && !document.querySelector('#boot:not(.done)')) {
        mark('command');
        if (published) mark('commandAfterCore');
        if (!warm && !measuring && committed && published) probe.ready=true;
      }
      if (measuring && (!warm || published) && (store.players.size!==count || store.fleets.size!==count ||
          (locationId && !current()))) staleFrames++;
    };
    probe.run=async()=>{
      if (!warm) {
        check(probe.ready && store.players.size===count && store.fleets.size===count,'Seed roster missing');
        const save=store.onRosterRead;
        store.onRosterRead=function(snap) {
          mark('save');
          const t=now(), result=save.call(this,snap);
          times.saveCallbackSync=now()-t;
          return result;
        };
        committed=published=false;
        start=now(); measuring=true;
        sample(callbacks,lastCallback); sample(draws,lastDraw);
        for (const reconnect of [...live.reconnectL]) reconnect();
        // The commander snapshot stays local. Only public paging is delayed.
        p.gridPending=false; p.online=true; p.readAt=live.lastBlockAt=Date.now();
        empire.emit();
        await store.loadCore();
        mark('loadCoreResolved');
      }
      while (marks.commandAfterCore===undefined || (!warm && marks.drawAfterCommit===undefined)) await wait(50);
      await wait(500);
      measuring=false;
      const total=now()-start;
      check(!violations && !staleFrames && current(),'Unsafe action or stale roster');
      check(store.players.size===count && store.fleets.size===count && store.guilds.size===32,'Wrong roster totals');
      check(warm ? marks.hydrate!==undefined && marks.result!==undefined && !committed :
        moves===2 && pages.player===count/batch && pages.fleet===count/batch && json.pageParse.length===2*count/batch,
        'Incomplete cache restore or roster walk');
      check(!store.homeOf.has(prior.planetId) && !store.players.list(prior.guildId)?.has(prior.id) &&
        store.fleets.list('away')?.size===Math.floor((count-1)/9)+1,'Stale movement index');
      const stats=a=>({count:a.length,sum:a.reduce((s,x)=>s+x,0),max:Math.max(0,...a)});
      function gaps(a) {
        const spans=a.slice(1).map((t,i)=>t-a[i]), max=Math.max(0,...spans), i=spans.indexOf(max);
        spans.sort((a,b)=>a-b);
        return {count:spans.length,p50:spans[Math.ceil(spans.length*.5)-1],p95:spans[Math.ceil(spans.length*.95)-1],
          max,worstStart:a[i],over50:spans.filter(x=>x>50).length,over100:spans.filter(x=>x>100).length};
      }
      const wall=warm?{readToResult:marks.result-marks.get,decodeWindow:marks.hydrate-marks.resultEnd,
        hydrateToDraw:marks.drawAfterCore-marks.hydrate,hydrateToCommand:marks.commandAfterCore-marks.hydrate}:
        {lastPageToCore:marks.core-marks.lastPageParsed,reindexToCore:marks.core-marks.reindex,
          coreToDraw:marks.drawAfterCore-marks.core,saveToCommit:marks.committed-marks.save};
      return {total,marks,wall,sync:times,largeJSON:Object.fromEntries(Object.entries(json).map(([k,v])=>[k,stats(v)])),
        drawGaps:gaps(draws),rafGaps:gaps(callbacks),longTasks:stats(tasks),pages,moves,staleFrames};
    };
    // Exhaustive checks deliberately run after frame and heap samples.
    probe.verify=()=>{
      for (let i=0;i<count;i++) {
        const row=i===marker?updated:pilot(i), owner=store.players.get(row.id), ship=store.fleets.get(row.fleetId);
        check(owner?.fleetId===row.fleetId && ship?.owner===row.id && store.homeOf.get(row.planetId)===row.id &&
          store.players.list(row.guildId)?.get(row.id)===owner && (!row.primaryAddress ||
          store.byAddress.get(row.primaryAddress)===row.id) && (ship.status==='away')===
          store.fleets.list('away').has(ship.id),'Missing roster row or index');
      }
      if (!warm) sessionStorage.setItem('roster-warm','1');
      return count;
    };
    if (warm) probe.ready=true;
  }});
}

const {STUDIO_DIST,STUDIO_URL,STUDIO_DPR='3',STUDIO_CPU_THROTTLE='1',STUDIO_ROSTER_MS='40'}=process.env;
assert.ok(!STUDIO_URL && STUDIO_DIST && existsSync(join(STUDIO_DIST,'index.html')),'Use an existing STUDIO_DIST only');
const dpr=Number(STUDIO_DPR),cpu=Number(STUDIO_CPU_THROTTLE),delay=Number(STUDIO_ROSTER_MS);
assert.ok([1,2,3].includes(dpr) && cpu>=1 && cpu<=20 && Number.isInteger(delay) && delay>=0 && delay<=1000);
process.env.STUDIO_SILENT='1';
const site=await serveSite();
async function run() {
  assert.equal(new URL(site.base).hostname,'127.0.0.1');
  const b=await openBrowser({w:390,h:844,mobile:true,dpr},{siteBase:site.base,reducedMotion:false,
    flags:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    init:`(${offline})();(${install})(${JSON.stringify(types)},${setup},${installTactics},${delay});`});
  let blocked=0;
  const send=async(method,args)=>{
    const r=await b.send(method,args);
    assert.ok(!r.error,method+' failed');
    return r.result;
  };
  const heap=async()=>{
    const r=await b.send('Runtime.getHeapUsage');
    return r.result?.usedSize ? r.result.usedSize/1048576 : null;
  };
  const ready=async warm=>{
    for (const end=Date.now()+60000;Date.now()<end;await sleep(75)) {
      assert.equal(blocked+b.problems.length,0,'Browser or isolation failure');
      if (await b.evaluate('window.rosterProbe?.warm==='+warm+' && rosterProbe.ready').catch(()=>false)) return;
    }
    throw Error('Roster startup timed out');
  };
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
    await send('Page.navigate',{url:site.base+'/live'});
    await ready(false);
    await sleep(750);
    assert.equal(await b.evaluate('devicePixelRatio'),dpr);
    const seeded=await heap(), reconnect=await b.evaluate('rosterProbe.run()',60000), saved=await heap();
    reconnect.verifiedPairs=await b.evaluate('rosterProbe.verify()');
    await send('Page.reload',{ignoreCache:false});
    await ready(true);
    const warm=await b.evaluate('rosterProbe.run()',40000), restored=await heap();
    warm.verifiedPairs=await b.evaluate('rosterProbe.verify()');
    assert.equal(blocked+b.problems.length,0,'Browser or isolation failure');
    return {chrome:b.version,gl:GL,dpr,cpu,pageDelayMs:delay,jsHeapMiB:{seeded,saved,restored},reconnect,warm};
  } finally {await b.close();}
}
try {console.log(JSON.stringify(await run(),(_,v)=>typeof v==='number'?Math.round(v*100)/100:v,2));}
finally {await site.close();}
