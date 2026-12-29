/* STUDIO_DIST=dist STUDIO_CPU_THROTTLE=4 STUDIO_DPR=3 STUDIO_ROSTER_MS=40 node scripts/studio/helionRoster.mjs
 * A real /live scene in an isolated profile. Seed the disk cache, reconnect
 * against older paged responses, then reload with public roster reads held.
 * Repeat the restore while a pilot moves twice during the disk read.
 * Add --guests to try a search, ship log and first tap before the roster arrives.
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
  const visit=Number(sessionStorage.getItem('roster-warm') || 0), warm=visit>0;
  const arriving=visit>=3, scouting=visit===10, firstLanding=visit===11;
  let release;
  const gate=arriving && new Promise(resolve=>{release=resolve;});
  let fontsAt,loopAt;
  if (scouting) {
    const load=document.fonts.load.bind(document.fonts);
    document.fonts.load=(...args)=>{
      fontsAt??=performance.now();
      return gate.then(()=>load(...args));
    };
  }
  if (arriving) localStorage.removeItem('structs.commander');
  const count=16000, batch=2000, marker=count-3, now=()=>performance.now();
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const check=(ok,msg)=>{if (!ok) throw Error(msg);};
  localStorage.setItem('structs.muted','1');
  localStorage.setItem('structs.pow','{"enabled":false,"autoSubmit":false}');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register=async()=>{};
  const probe=window.rosterProbe={visit,ready:false};
  const marks={}, draws=[], callbacks=[], tasks=[], times={};
  const pages={player:0,fleet:0,guild:0}, json={pageParse:[],cacheParse:[],cacheStringify:[]};
  let measuring=warm, start=0, lastDraw, lastCallback, violations=0, staleFrames=0, moves=0;
  let committed=false, published=false, locationId=warm?'2-300043':'';
  const mark=(k,at)=>{if (measuring) marks[k]??=(at??now())-start;};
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
    } else if (warm && marks.resultEnd!==undefined && !published && Array.isArray(value) && /^[019]-\d+$/.test(value[0]?.id)) {
      json.cacheParse.push(end-t);
      mark('firstChunk');
      marks.lastChunk=end-start;
      // Deliver reports between decode tasks. The last player's fleet
      // remains near the end of the disk snapshot we are reading.
      if (visit===2 && (moves===0 && value[0].id.startsWith('1-') || moves===1 && value[0].id.startsWith('9-')))
        queueMicrotask(()=>probe.move(moves?'2-300045':'2-300044'));
    }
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
    const account={playerId:p.playerId,label:p.name,address:p.address,index:0},watched=[];
    const accounts=arriving && !firstLanding && !scouting?[]:[account];
    Object.defineProperties(wallet,{unlocked:{get:()=>!!accounts.length},state:{get:()=>accounts.length?'unlocked':'empty'},
      accounts:{value:accounts}});
    if (firstLanding) {
      empire.players.set(p.playerId,{...p,planet:null,planetId:'',fleet:null,structs:new Map()});
    } else if (arriving && !scouting) {
      empire.players.delete(p.playerId);
      p.account=-1;
      empire.watch=id=>watched.push(id);
    }
    wallet.key=txq.enqueue=()=>{violations++;throw Error('No signing or orders');};
    const pilots=[...store.players.values()], ships=[...store.fleets.values()];
    store.players.clear(); store.fleets.clear(); store.homeOf.clear();
    // Four guildmates host the visitor in turn. Keep their own ships
    // home so the changing orbit is the first guild signal.
    const hosts=['Nora','Pax','Rune','Isla'];
    const pilot=i=>pilots[i] || {id:'1-'+(100000+i),index:String(100000+i),name:i===marker?'Sable':hosts[i-42] || 'Nacre '+i,
      guildId:hosts[i-42]?p.guildId:i%32===4?'0-6':'0-'+(i%32+1),guildRank:'1',substationId:'4-'+(200+i%32),planetId:'2-'+(300000+i),
      fleetId:'9-'+(200000+i),creator:'fixture'+String(i).padStart(38,'0'),
      primaryAddress:'fixture'+String(i).padStart(38,'0'),pfp:'',pfpClientRenderAttributes:'{"visor":2,"color":4}'};
    const away=i=>i===46 || i%9===0 && !hosts[i-42];
    const fleet=i=>ships[i] || {id:'9-'+(200000+i),owner:'1-'+(100000+i),commandStruct:'5-'+(400000+i),
      status:away(i)?'away':'onStation',locationId:'2-'+(300000+i+Number(away(i))),locationType:'planet',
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
    const current=()=>{
      const row=store.players.get(prior.id), ship=store.fleets.get(prior.fleetId);
      return ship?.locationId===locationId && ship.owner===prior.id && row?.name===updated.name &&
        row.planetId===updated.planetId && store.homeOf.get(updated.planetId)===prior.id &&
        row.guildId===updated.guildId && store.players.list(updated.guildId)?.get(prior.id)===row;
    };
    function move(to) {
      locationId=to;
      const tx={hash:String(++moves).repeat(64),height:++live.height,time:Date.now(),events:[
        {type:'EventPlayer',data:updated},{type:'EventFleet',data:{...fleet(marker),status:'away',locationId:to}}]};
      for (const receive of [...live.txL]) receive(tx);
      check(current(),'Live movement missing');
      mark('move'+moves);
    }
    probe.move=move;
    probe.arrive=async()=>{
      const until=async(fn,msg)=>{
        for (const end=now()+7000;now()<end;await wait(20)) if (fn()) return;
        throw Error(msg);
      };
      await until(()=>x.screens().live?.active && !document.querySelector('#boot:not(.done)'),'Guest opening missing');
      const s=x.screens().live;
      const button=k=>s.root.querySelector('[data-k="'+k+'"]');
      if (scouting) {
        check(location.pathname==='/live/'+p.playerId && loopAt-fontsAt<700,'Pilot link waited for the font timeout');
        check(!store.coreLoaded && s.p===p && s.root.dataset.mode==='command','Expected a commander before the roster');
        button('play-raid').click();
        await until(()=>button('chart'),'Missing scout action');
        button('chart').click();
        const search=()=>s.root.querySelector('aside[data-place=chart] input[type=search]');
        await until(search,'Scout search did not open');
        const input=search(),type=q=>{input.value=q; input.dispatchEvent(new Event('input'));};
        const destination=()=>button('scan-'+updated.planetId);
        input.focus();
        type(updated.name);
        check(!destination(),'Scout found a pilot before the roster');
        release();
        await until(()=>destination()?.textContent.includes(updated.name),'Scout failed to resume on the saved roster');
        check(document.activeElement===input && input.value===updated.name,'Scout dropped the initial query');
        destination().focus();
        const planet={id:updated.planetId,owner:updated.id,name:'Farspring',status:'active'};
        store.ingest({height:live.height,events:[{type:'EventPlanet',data:planet}]});
        await until(()=>destination()?.textContent.includes(planet.name),'Scout ignored the world name');
        check(document.activeElement===destination(),'Scout dropped the selected world');
        input.focus();
        type('nacre');
        await until(()=>!destination() && s.root.querySelectorAll('[data-k^="scan-"]').length===24,'Scout result cap changed');
        type('withdrawn query');
        type('farspring');
        await until(()=>destination()?.textContent.includes(planet.name),'Scout lost the replacement query');
        type('absent query');
        button('Close').click();
        move('2-300045');
        await wait(150);
        check(!search() && !s.station.planet && !violations,'A retired search changed the plan');
        sessionStorage.setItem('roster-warm',String(visit+1));
        return {scout:true,loopAfterFontStart:loopAt-fontsAt};
      }
      if (firstLanding) {
        const menu=async settled=>{
          const item=k=>s.root.querySelector('aside[data-place=menu] [data-k="'+k+'"]');
          button('Bridge menu').click();
          await until(()=>item('Refresh'),'Bridge menu missing');
          check(item('Orders') && item('crew') && !!item('list-build')===settled,'Wrong first landing menu');
          item('Orders').closest('details').open=true;
          item('Orders').click();
          await until(()=>s.root.querySelector('aside[data-place=orders] .ho-orders [data-k=resume]'),
            'Orders unavailable during first landing');
          button('Close').click();
        };
        const arrives=()=>{
          empire.players.set(p.playerId,p);
          empire.emit();
          return until(()=>s.p===p && !s.belt.hidden && !button('play-build')?.disabled,'Build missing after landing');
        };
        await until(()=>s.root.dataset.report==='landing','Missing first claim');
        check(button('/command')?.textContent.includes('Claim home') && s.belt.hidden && button('/refresh'),
          'First landing should offer claim and refresh before tactics');
        const beacon=button('pin-beacon'), scans=[];
        const point=s.world.radar.position.clone().project(s.camera);
        check(beacon?.getClientRects().length && s.world.pick((point.x+1)*innerWidth/2,(1-point.y)*innerHeight/2)==='beacon',
          'Missing first scan beacon or hit target');
        empire.refresh=async id=>scans.push(id);
        beacon.click();
        check(scans.length===1 && scans[0]===p.playerId && !violations,'Beacon should request one reading');
        await menu(false);
        release();
        await until(()=>store.coreLoaded,'Missing public roster');
        check(s.belt.hidden && s.world.pins.every(pin=>pin.kind==='signal'),'A saved home became an active colony');
        await arrives();
        check(!button('pin-beacon'),'First beacon survived landing');
        empire.players.set(p.playerId,{...p,planet:null});
        empire.emit();
        await until(()=>s.root.dataset.report==='sync','No feedback after a failed planet read');
        check(!button('/command') && button('/refresh') && !s.belt.hidden && button('play-build')?.disabled,
          'Unread home confused with first landing or offered building');
        await menu(true);
        await arrives();
        check(!violations && !watched.length,'Unexpected watch or order on first landing');
        return {firstLanding:true,scanned:true,recovered:true};
      }
      const search=()=>s.root.querySelector('aside[data-place=pilots] input[type=search]');
      const log=()=>s.root.querySelector('aside[data-place=log]');
      const pendingLog=()=>log()?.querySelector('[role=status]')?.textContent.includes('first fleet report') &&
        log().querySelector('[data-k="Watch a player"]')?.getClientRects().length;
      const tab=visit===4?'home':visit===5 || visit===7?'fleet':visit===6?'guild':'now';
      let input,drawer;
      check(!s.id && !s.p && !store.coreLoaded && button('watch')?.getClientRects().length,'Guest already assigned');
      const opening=now();
      if (visit===3) {
        button('watch').click();
        await until(search,'Pilot search did not open');
        input=search();
        input.focus();
        input.value=updated.name;
        input.dispatchEvent(new Event('input'));
      } else if (visit===9) {
        button('Log').click();
        await until(pendingLog,'Missing guest log before pilot assignment');
        drawer=log();
      } else {
        if (visit===6) button('tab-home').click();
        if (tab!=='now') button('tab-'+tab).click();
      }
      const resume=now();
      release();
      await until(()=>store.coreLoaded && watched.length,'No first watch');
      const assigned=now();
      check(watched[0]===p.playerId && !s.p && current(),'Wrong first guest');
      check(button('tab-'+tab)?.ariaPressed==='true','First view was lost before receiving the pilot');
      if (input) {
        check(search()===input && input===document.activeElement,'Pilot search closed when the roster arrived');
        await until(()=>button('watch-'+prior.id)?.textContent.includes('Fleet over Pax'),'Fleet missing from search');
      }
      if (drawer) check(log()===drawer && pendingLog(),'Pilot assignment interrupted the pending log');
      let preview;
      if (visit===8) {
        const pin=()=>button('pin-'+p.planetId);
        await until(()=>pin()?.getClientRects().length,'No last known home during a slow approach');
        const rect=pin().getBoundingClientRect();
        check(s.dock.textContent.includes('Last known home') && pin().textContent.includes('View planet') &&
          pin().scrollWidth<=pin().clientWidth+1 && !s.p && s.belt.hidden &&
          document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)?.closest('button')===pin(),
          'Last known home is unlabeled or unreachable');
        preview={delay:now()-assigned,worstDraw:Math.max(0,...draws.slice(1).map((at,i)=>at-draws[i]).filter((_,i)=>draws[i]>=assigned))};
        pin().click();
        check(button('tab-home').ariaPressed==='true','Globe did not select the planet');
      } else check(!s.world.pins.length && !s.world.worlds.length,'A quick reading should skip the globe');
      const signIn=visit===7;
      if (signIn) {
        window.dispatchEvent(new KeyboardEvent('keydown',{key:'l'}));
        await until(pendingLog,'Missing guest log after pilot assignment');
        accounts.push(account); p.account=0;
      }
      const received=now();
      p.readAt=live.lastBlockAt=Date.now();
      empire.players.set(p.playerId,p);
      if (signIn) wallet.emit();
      empire.emit();
      await until(()=>s.p?.playerId===p.playerId,'Missing pilot');
      const yard=visit===4 || preview?'planet':visit===5?'fleet':'';
      if (yard) await until(()=>s.field?.yard===yard && s.root.dataset.field==='browse','Field did not open');
      await wait(125);
      check(s.root.dataset.mode===(signIn?'command':'watch') && s.root.dataset.tab===(signIn?'now':preview?'home':tab) &&
        !s.queuedTab && (s.field?.yard || '')===yard,'First view changed unexpectedly');
      if (input) check(search()===input && input===document.activeElement && input.value===updated.name,
        'Lost search focus or query on first public reading');
      if (drawer) {
        check(log()===drawer && !pendingLog() && drawer.textContent.includes(p.name+' · Observations') &&
          !drawer.querySelector('[data-k="Track orders"]') && document.activeElement===button('Close'),
          'Public log failed to update in place or exposed private orders');
        button('Close').click();
        check(!log(),'Pending log stayed open after dismissal');
      }
      if (signIn) check(!log(),'Guest log crossed sign-in');
      check(watched.length===1 && !violations,'Repeated watch or order while arriving');
      sessionStorage.setItem('roster-warm',String(visit+1));
      return {tab,search:!!input,log:!!drawer,signIn,yard,opening,watchAfterResume:assigned-resume,received,preview};
    };
    probe.guild=async()=>{
      const s=x.screens().live;
      const shown=host=>{
        const line=s.root.querySelector('.hl-text p'), scout=s.root.querySelector('[data-k="/planet/'+locationId+'"]');
        return line?.textContent.includes(updated.name+'’s fleet') && line.textContent.includes(host+'’s world') &&
          scout?.textContent.includes('Scout world') && line.getClientRects().length && scout.getClientRects().length;
      };
      const see=async i=>{
        const start=now();
        if (i===45) s.root.querySelector('[data-k="tab-guild"]').click();
        else move('2-'+(300000+i));
        let waiting=0;
        do {
          await new Promise(resolve=>requestAnimationFrame(resolve));
          if (shown(hosts[i-42])) return {ms:now()-start,waiting};
          waiting++;
        } while (now()-start<4000);
        throw Error('Missing guild orbit or scout action for '+hosts[i-42]+' · '+s.root.querySelector('.hl-text p')?.textContent);
      };
      const open=await see(45), first=await see(44), second=await see(43);
      check(!violations && current() && moves===4,'Wrong fleet or unexpected order during guild review');
      return {open,first,second};
    };
    // Exercise the production guest picker independently of the renderer
    // and of subscription setup. No identity is selected, and the mock
    // screen already watches the expected winner, so sync can return.
    probe.guest=()=>{
      const pinned=localStorage.getItem('structs.commander'), sync=x.screens().live.sync;
      const active=Object.getOwnPropertyDescriptor(wallet,'active');
      const choose=id=>{
        const view={id,waited:1,watching:empire.commands(id)?'':id};
        const started=now();
        sync.call(view);
        const ms=now()-started;
        check(view.guest===id,'Unexpected guest selection');
        return ms;
      };
      const last=store.fleets.get(prior.fleetId);
      try {
        Object.defineProperty(wallet,'active',{configurable:true,value:null});
        localStorage.removeItem('structs.commander');
        const first=choose(p.playerId);
        last.air[0]='5-777';
        choose(p.playerId); // ties keep the earlier candidate
        last.land[0]='5-778';
        const later=choose(prior.id);
        return {first,later};
      } finally {
        last.air[0]=last.land[0]='';
        if (active) Object.defineProperty(wallet,'active',active);
        else delete wallet.active;
        if (pinned) localStorage.setItem('structs.commander',pinned);
      }
    };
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
      if (arriving) return gate.then(()=>hydrate.call(this,snapshot));
      mark('hydrate');
      const t=now(), value=hydrate.call(this,snapshot);
      times.hydrateSync=now()-t;
      mark('hydrateReturn');
      return value;
    };
    store.onCore(()=>{mark('core');published=true;});
    const boot=engine.start, draw=engine.draw;
    engine.start=function() {
      loopAt=now();
      live.state='live'; p.readAt=live.lastBlockAt=Date.now();
      empire.emit();
      return boot.call(this);
    };
    engine.draw=function(s,dt) {
      draw.call(this,s,dt);
      if (s!==x.screens().live || !s.active) return;
      lastDraw=now();
      sample(draws,lastDraw);
      mark('firstLive',lastDraw);
      if (published) mark('drawAfterCore',lastDraw);
      if (committed) mark('drawAfterCommit',lastDraw);
      if (s.p===p && s.root.dataset.mode==='command' && !document.querySelector('#boot:not(.done)')) {
        mark('command',lastDraw);
        if (locationId && current()) {
          mark('pilot',lastDraw);
          if (moves) mark('pilotAfterMove'+moves,lastDraw);
        }
        if (published) mark('commandAfterCore',lastDraw);
        if (!warm && !measuring && committed && published) probe.ready=true;
      }
      if (measuring && ((!warm || published) && (store.players.size!==count || store.fleets.size!==count) ||
          (moves || published) && locationId && !current())) staleFrames++;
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
      check(marks.pilot!==undefined && (visit!==2 || moves===2 && marks.move2<marks.core && marks.pilotAfterMove2!==undefined),
        'Missing first pilot sighting or interrupted cache movement');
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
      const wall=warm?{readToResult:marks.result-marks.get,decodeWindow:marks.lastChunk-marks.resultEnd,
        lastChunkToDraw:marks.drawAfterCore-marks.lastChunk,lastChunkToCommand:marks.commandAfterCore-marks.lastChunk,
        commandToPilot:marks.pilot-marks.command}:
        {lastPageToCore:marks.core-marks.lastPageParsed,reindexToCore:marks.core-marks.reindex,
          coreToDraw:marks.drawAfterCore-marks.core,saveToCommit:marks.committed-marks.save};
      return {total,marks,wall,sync:times,largeJSON:Object.fromEntries(Object.entries(json).map(([k,v])=>[k,stats(v)])),
        drawGaps:gaps(draws),commandGaps:gaps(draws.filter(t=>t>=marks.command)),rafGaps:gaps(callbacks),longTasks:stats(tasks),pages,moves,staleFrames};
    };
    // Exhaustive checks deliberately run after frame and heap samples.
    probe.verify=()=>{
      for (let i=0;i<count;i++) {
        const row=i===marker?updated:pilot(i), owner=store.players.get(row.id), ship=store.fleets.get(row.fleetId);
        const expected=i===marker?{locationId,status:'away'}:fleet(i);
        check(owner?.fleetId===row.fleetId && owner.name===row.name && ship?.owner===row.id &&
          ship.locationId===expected.locationId && ship.status===expected.status && store.homeOf.get(row.planetId)===row.id &&
          store.players.list(row.guildId)?.get(row.id)===owner && (!row.primaryAddress ||
          store.byAddress.get(row.primaryAddress)===row.id) && (ship.status==='away')===
          store.fleets.list('away').has(ship.id),'Missing roster row or index');
      }
      sessionStorage.setItem('roster-warm',String(visit+1));
      return count;
    };
    if (warm) probe.ready=true;
  }});
}

// Inject only after the timed runs. Keep the drawer open across roster
// changes, without a lobby, empire refresh or a fifteen-second tick.
async function crewCoverage() {
  const {store,live,screens,wallet,txq}=window.__structs,s=screens().live;
  const check=(ok,msg)=>{if (!ok) throw Error('Coverage · '+msg);};
  const button=key=>s.root.querySelector('[data-k="'+key+'"]');
  const until=async(fn,msg)=>{
    for(let end=performance.now()+6000;performance.now()<end;) {
      if (fn()) return;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    throw Error('Coverage · '+msg);
  };
  button('Bridge menu').click();
  await until(()=>button('crew'),'missing Crew');
  button('crew').click();
  await until(()=>button('crew-Coverage'),'missing Coverage');
  const initial=new Set(store.changeL), watcher=()=>[...store.changeL].find(f=>!initial.has(f));
  button('crew-Coverage').click();
  const root=s.root.querySelector('.hc-crew');
  const card=()=>[...root.querySelectorAll('.hc-card')].find(c=>c.textContent.includes('Sable’s fleet'));
  function sighting(id,name,title='Visitor at a guild home') {
    const row=card(),action=row?.querySelector('button');
    check(row?.textContent.includes(title) && row.textContent.includes(name),'wrong sighting for '+name);
    check(action?.dataset.k==='crew-/planet/'+id && action.textContent==='Inspect orbit','wrong destination for '+name);
    return action;
  }
  const feed=(type,data)=>store.ingest({height:live.height,events:[{type,data}]});
  const first=sighting('2-300043','Pax'), listener=watcher();
  check(listener,'missing watch');
  const outsider=store.players.get('1-100101');
  feed('EventPlayer',{...outsider,name:'Ferry'});
  feed('EventFleet',{...store.fleets.get(outsider.fleetId),status:'away',locationId:'2-300102'});
  await Promise.resolve();
  check(watcher()===listener && first.isConnected,'unrelated fleet refreshed the drawer');

  let edits=0;
  const observer=new MutationObserver(records=>{edits+=records.length;});
  observer.observe(root,{childList:true});
  window.rosterProbe.move('2-300044');
  window.rosterProbe.move('2-300045');
  await Promise.resolve();
  edits+=observer.takeRecords().length;
  observer.disconnect();
  sighting('2-300045','Isla');
  check(edits===1 && !first.isConnected,'a burst showed an intermediate destination');
  const host=store.players.get(store.homeOf.get('2-300045'));
  const sable=[...store.players.values()].find(p=>p.name==='Sable');
  feed('EventPlayer',{...host,guildId:sable.guildId});
  await Promise.resolve();
  check(!card() && root.querySelector('button[data-k^="crew-/live/"][data-k$="/fleet"]'),'stale sighting after the host left');
  feed('EventPlayer',{...sable,guildId:host.guildId});
  await Promise.resolve();
  sighting('2-300045','Isla','Fleet away');
  button('crew-Calls').click();
  check(!watcher(),'watch survived leaving Coverage');
  window.rosterProbe.move('2-89');
  button('crew-Coverage').click();
  check(!card(),'former member carried into a neutral orbit');
  const vela=store.players.get('1-510');
  feed('EventPlayer',{...vela,guildId:host.guildId});
  await Promise.resolve();
  const inspect=sighting('2-89','Vela'), last=watcher();
  inspect.click();
  await until(()=>s.station?.target?.planetId==='2-89','Inspect orbit missed Rill');
  check(!root.isConnected && !store.changeL.has(last),'watch survived closing Crew');
  check(wallet.active.playerId===window.fixture.p.playerId && location.pathname==='/live' && !txq.jobs.length,
    'inspection switched commander or issued an order');
  return {edits,scouted:s.station.target.worldName};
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
  const ready=async visit=>{
    for (const end=Date.now()+60000;Date.now()<end;await sleep(75)) {
      assert.equal(blocked+b.problems.length,0,'Browser or isolation failure');
      if (await b.evaluate('window.rosterProbe?.visit==='+visit+' && rosterProbe.ready').catch(()=>false)) return;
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
    await ready(0);
    await sleep(750);
    assert.equal(await b.evaluate('devicePixelRatio'),dpr);
    const seeded=await heap(), reconnect=await b.evaluate('rosterProbe.run()',60000), saved=await heap();
    reconnect.verifiedPairs=await b.evaluate('rosterProbe.verify()');
    await send('Page.reload',{ignoreCache:false});
    await ready(1);
    const warm=await b.evaluate('rosterProbe.run()',40000), restored=await heap();
    warm.verifiedPairs=await b.evaluate('rosterProbe.verify()');
    await send('Page.reload',{ignoreCache:false});
    await ready(2);
    const duringRestore=await b.evaluate('rosterProbe.run()',40000);
    duringRestore.verifiedPairs=await b.evaluate('rosterProbe.verify()');
    const guild=await b.evaluate('rosterProbe.guild()',15000);
    const guest=await b.evaluate('rosterProbe.guest()');
    const coverage=await b.evaluate('('+crewCoverage+')()',25000);
    const arrivals=[];
    if (process.argv.includes('--guests')) for(let visit=3;visit<=11;visit++) {
      if (visit>=10) await send('Page.navigate',{url:site.base+(visit===10?'/live/1-340':'/live')});
      else await send('Page.reload',{ignoreCache:false});
      await ready(visit);
      arrivals.push(await b.evaluate('rosterProbe.arrive()',30000));
    }
    assert.equal(blocked+b.problems.length,0,'Browser or isolation failure');
    return {chrome:b.version,gl:GL,dpr,cpu,pageDelayMs:delay,jsHeapMiB:{seeded,saved,restored},reconnect,warm,duringRestore,guild,guest,coverage,arrivals};
  } finally {await b.close();}
}
try {console.log(JSON.stringify(await run(),(_,v)=>typeof v==='number'?Math.round(v*100)/100:v,2));}
finally {await site.close();}
