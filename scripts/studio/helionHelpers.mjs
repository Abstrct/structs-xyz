/** A large roster on the actual production build. All positions and previous
 * orders live only in this browser. No worker, signer or external requests. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep,PAD_STUB,padPress} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';

const shots=process.env.STUDIO_OPERATOR_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});

function install(extractor,gambit) {
  const {wallet,empire,txq,replicants,navigate}=window.__structs;
  const f=window.fixture,{p}=f;
  if (!txq.paused || p.address!=='fixture') throw Error('Offline commander required');
  // Exercise both pause states without dispatching the in-memory jobs.
  txq.step=async()=>false;
  wallet.key=()=>{throw Error('Offline pilot');};
  f.pauseOrders=paused=>{txq.paused=paused;empire.emit();};
  f.home(false);
  wallet.active.role='primary';
  const names=['Kestrel','Vesper','Aster','Ember','Finch','Grove','Zephyr','Harbor','Isla','Juno','Kite','Lumen','Mira','Nova'];
  for (const [i,name] of names.entries()) {
    const index=i+1,address='crew-'+index,playerId='1-'+(600+index),planetId='2-'+(600+index),fleetId='9-'+(600+index);
    const role=['productive','raider','bait'][i%3];
    wallet.accounts.push({index,address,playerId,label:name,role});
    const steps=new Map(),structId='5-'+(600+index);
    if (role==='bait') steps.set(structId,{structId,playerId,planetId,kind:1,underRaid:index===6,online:true});
    empire.players.set(playerId,{...p,name,address,account:index,playerId,planetId,fleetId,steps,structs:new Map(),
      readAt:index===4?Date.now()-80000:Date.now(),
      planet:{Planet:{id:planetId,owner:playerId,status:'active',name:'Colony '+name},gridAttributes:{ore:'2'}},
      fleet:{id:fleetId,owner:playerId,locationId:planetId,status:'onStation'}});
  }
  // Lumen has 350 W free. Juno and Mira share the station but are paused.
  const deadline=String(Math.floor(Date.now()/1000)+600);
  for (const [i,capacity] of [[12,300000n],[10,375000n],[13,200000n]]) {
    const helper=empire.players.get('1-'+(600+i)), rig='5-'+(600+i);
    const flagship={...p.structs.get('5-1'),id:'5-'+(800+i),locationId:helper.fleetId,online:true};
    helper.fleet.commandStruct=flagship.id;
    helper.structs.set(flagship.id,flagship);
    helper.structs.set(rig,{id:rig,typeId:14,type:extractor,locationId:helper.planetId,locationType:'planet',
      built:true,online:false,materialized:true,health:3,ambit:'land',slot:0});
    Object.assign(helper.planet.Planet,{land:[rig],locationListCount:'0'});
    Object.assign(helper,{substationId:'4-41',capacity,connectionCapacity:100000n,structsLoad:50000n,
      day:{day:'8',height:'1000',deadline,rules:{mineSteps:3,refineSteps:6}}});
    helper.steps.set(rig,{structId:rig,playerId:helper.playerId,planetId:helper.planetId,kind:1,underRaid:false,
      online:false,solvedToday:false,hasOre:true,attempt:'8',progress:2,required:3,nextStep:3,
      job:null,activationBlocker:'',submissionBlocker:'inactive'});
  }
  const local=window.fetch;
  f.reads=0;
  f.station={capacity:'500000',load:'150000',connectionCount:'3',connectionCapacity:'100000',connectionCapacityMaximum:'0'};
  f.feed={id:'6-6',controller:'1-610',sourceObjectId:'1-610',type:'static',destinationId:''};
  f.join=station=>{
    // A fourth pilot arrives alongside more supply. Each share stays
    // the same, but the contribution needed to restore a rig changes.
    if (station===41) Object.assign(f.station,{connectionCount:'4',capacity:'611112'});
    const tx={height:1002,time:Date.now(),hash:'B'.repeat(64),events:[{
      type:'EventGrid',data:{attributeId:'7-4-'+station,value:'4'}}]};
    for (const receive of window.__structs.live.txL) receive(tx);
  };
  window.fetch=async(request,init={})=>{
    const url=new URL(request.url || request,location.href);
    if ((init.method || request.method || 'GET')!=='GET') throw Error('Unexpected station order');
    const path=url.pathname;
    if (f.feeds) {
      const rig='5-612',target=empire.players.get('1-612');
      if (path.endsWith('/blocks/latest')) return Response.json({block:{header:{height:'1001',time:new Date().toISOString()}}});
      if (path==='/structs/production/struct/'+rig) return Response.json({window:target.day,production:target.steps.get(rig)});
      if (path==='/structs/planet/2-612') return Response.json(target.planet);
      if (path==='/structs/owner/1-612/reactor-diversity') return Response.json({stored:{ownerId:target.playerId},
        storedCapacity:String(target.capacity),usablePrimaryCapacity:String(target.capacity),infusionInventoryComplete:true});
      for (const colony of [p,target,empire.players.get('1-610')]) {
        const {playerId:id,address,name,planetId,guildId,substationId,capacity,load,structsLoad}=colony;
        if (path==='/structs/player/'+id) return Response.json({Player:{id,name,planetId,guildId,substationId},
          gridAttributes:{capacity:String(capacity),load:String(load),structsLoad:String(structsLoad)}});
        if (path==='/structs/address/'+address) return Response.json({address,playerId:id,permissions:'2048'});
      }
      if (path==='/structs/allocation') return Response.json({Allocation:[f.feed]});
      if (path==='/structs/allocation/'+f.feed.id) {
        if (f.pauseOnRead) {f.pauseOnRead=false;f.pauseOrders(true);}
        return Response.json({Allocation:f.feed,gridAttributes:{power:'500000'}});
      }
    }
    if (path!=='/structs/substation/4-41') return local(request,init);
    f.reads++;
    return Response.json({Substation:{id:'4-41',owner:'0-5',name:'Harbor'},gridAttributes:f.station});
  };
  const actor=i=>wallet.accounts[i];
  const job=(index,status,extra={})=>({id:'local-'+index,status,source:'replicant',updatedAt:Date.now(),createdAt:Date.now(),
    label:'MsgPlanetExplore · 2-801 · slot 9',account:index,playerId:actor(index).playerId,signer:actor(index).address,
    msgs:[{typeUrl:'/structs.structs.MsgPlanetExplore',value:{}}],...extra});
  txq.jobs.push(job(1,'failed',{unknown:true}),job(1,'failed',{signer:'other',error:'Foreign power failure'}),
    job(2,'waiting'),job(5,'failed',{error:'Insufficient power'}),job(8,'success',{updatedAt:Date.now()-10000}));
  replicants.interruptions.set(actor(7).address,{owner:p.address,actor:actor(7),at:Date.now()});
  replicants.setPaused(wallet.active,[actor(10),actor(13)],true);
  // Only colony readings change during a shift. Pausing or inspecting
  // another helper must never manufacture a new order for either pilot.
  f.shift=phase=>{
    const pilot=empire.players.get('1-612'),rig=pilot.structs.get('5-612'),step=pilot.steps.get(rig.id);
    const credit=phase==='credit',checking=phase==='checking',short=phase==='short';
    Object.assign(pilot,{gridPending:checking,online:!checking && !short,readAt:Date.now(),
      connectionCapacity:short?100000n:250000n,structsLoad:credit?50000n:550000n});
    f.station.connectionCapacityMaximum='0';
    rig.online=!credit;
    Object.assign(step,{online:!credit,progress:credit?0:2,solvedToday:credit,activationBlocker:credit?'solved_today':'active',
      submissionBlocker:'',job:credit?null:{day:'8',step:3,startHeight:'980',challenge:'fixture',work:'1'}});
    empire.emit();
  };
  f.ship=built=>{
    const pilot=empire.players.get('1-602'),id='5-702';
    const order=txq.jobs.find(j=>j.id==='local-2');
    Object.assign(order,{status:'success',updatedAt:Date.now()-1000,msgs:[
      {typeUrl:'/structs.structs.MsgStructBuildInitiate',value:{structTypeId:3,operatingAmbit:'air',slot:0}}]});
    pilot.structs.set(id,{id,typeId:3,type:gambit,locationId:pilot.fleetId,locationType:'fleet',
      built,online:built,materialized:true,health:3,ambit:'air',slot:0});
    pilot.builds=new Map(built?[]:[[id,{startHeight:'980',challenge:'fixture'}]]);
    if (built) txq.jobs.unshift(job(2,'success',{id:'local-complete',source:'pow',
      msgs:[{typeUrl:'/structs.structs.MsgStructBuildComplete',value:{structId:id}}]}));
    pilot.readAt=Date.now();
    empire.emit();
  };
  f.switchRole=(index,role)=>{wallet.accounts[index]={...actor(index),role};empire.emit();};
  wallet.setAccount=(index,patch)=>{
    if (index!==4 || Object.keys(patch).join()!=='role' || patch.role!=='raider') throw Error('Unexpected account update');
    f.switchRole(index,patch.role);
  };
  f.signup=()=>{
    const index=wallet.accounts.length,address='manual';
    wallet.accounts.push({index,address,label:'Orchid',role:'key'});
    replicants.births.push({index,name:'Orchid',role:'bait',owner:'fixture',address,error:'Network error'});
    empire.emit();
  };
  empire.refresh=async id=>{
    const colony=empire.players.get(id);
    if (id==='1-604' && colony) {colony.readAt=Date.now();empire.emit();}
  };
  // Keep the simulated block feed fresh even on a software renderer. Ember's
  // report stays stale until the operator explicitly requests it.
  setInterval(()=>{
    const now=Date.now();
    window.__structs.live.lastBlockAt=now;
    for (const colony of empire.players.values()) if (now-colony.readAt<60000) colony.readAt=now;
  },10000);
  navigate('/live');
}

async function test(site,w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,init:PAD_STUB+';('+offline+')();',
    flags:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=expr=>b.evaluate(`(()=>{const $=s=>document.querySelector(s),all=s=>Array.from(document.querySelectorAll(s)),f=window.fixture,x=window.__structs;
    return (${expr})})()`);
  const until=async expr=>{
    for (const end=Date.now()+20000;Date.now()<end;await sleep(60)) {
      assert.deepEqual(b.problems,[]);
      const found=await read(expr);
      if (found) return found;
    }
    throw Error(expr+'\n'+await read('document.body.innerText.slice(-1500)'));
  };
  const press=async selector=>{
    const point=await until(`(async()=>{
      const el=$(${JSON.stringify(selector)});
      if (!el || el.disabled) return;
      el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
      await new Promise(requestAnimationFrame);
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return el.isConnected && el.contains(document.elementFromPoint(x,y)) && {x,y};
    })()`);
    if (mobile) {
      await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else for(const type of ['mousePressed','mouseReleased'])
      await b.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
  };
  const tap=key=>press('[data-k="'+key+'"]');
  const choose=key=>tap('rep:'+key);
  const content=async(selector='.hrp-team')=>{
    const text=await read('$('+JSON.stringify(selector)+').innerText');
    assert.doesNotMatch(text,/\b\d+-\d+\b|slot \d+|MsgPlanet|Foreign|Network error/i);
    return text;
  };
  const capture=async name=>{
    await sleep(140);
    await content('.hl-drawer');
    assert.ok(await read("$('.hl-drawer').scrollWidth<=$('.hl-drawer').clientWidth+1"),name+' overflow');
    assert.equal(await read('f.orders.length'),0);
    if(shots)writeFileSync(shots+'/'+name+'-'+w+'.jpg',await b.shot('jpeg',90));
  };
  const pad=key=>padPress(b,key);
  const focus=()=>read('document.activeElement.dataset.k');
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await until("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})();`);
    // The elected tab reloads its queue once. Add the fixture after that read.
    await until('x.txq.signerHere');
    await b.evaluate(`(${install})(${JSON.stringify(types[13])},${JSON.stringify(types[2])}); window.dispatchEvent(new Event('gamepadconnected'));`);
    await until("!!$('.voyage[data-mode=command]')");
    await tap('Bridge menu');
    await tap('Replicants');
    await until("all('.hrp-row').length===14");
    await capture('roster');
    await choose('filter:exceptions');
    assert.deepEqual(await read("all('.hrp-open strong').map(el=>el.innerText)"),['Kestrel','Zephyr','Finch','Grove','Lumen']);
    assert.match(await content(),/Power needed.*Lumen.*Lasersword · 2\/3 · 150 W short to start · Reset in/is);
    await capture('exceptions');
    await choose('crew-12:report');
    assert.match(await content(),/Lumen.*Lasersword · 2\/3 · 150 W short to start.*350 W free/is);
    await capture('idle-rig');
    assert.equal(await read('f.reads'),0);
    await choose('crew-12:station');
    await until("$('.hrp-team').textContent.includes('Shared station')");
    assert.match(await content(),/3 connected.*500 W for Lumen.*100 W to 250 W.*187.5 W each/is);
    assert.match(await content(),/Lumen · Lasersword · Orders off.*Enough power.*62\.5 W short/is);
    assert.match(await content(),/Juno · Lasersword · Paused.*Enough power.*Mira · Lasersword · Paused.*100 W short.*162\.5 W short/is);
    assert.deepEqual(await read("[f.reads,x.wallet.active.playerId,x.replicants.paused(x.wallet.account(10))]"),[1,'1-340',true]);
    await read("$('.hrp-proof').scrollIntoView({block:'center',behavior:'instant'})");
    await capture('shared-shift');
    const menu="$('[data-k=\"rep:source\"]')";
    assert.equal(await read(menu+'.innerText'),'Choose a supply pilot');
    await read('f.feeds=true');
    await choose('source');
    assert.equal(await read("!!$('[data-k=\"rep:crew-12:supply\"]')"),false);
    await capture('suppliers');
    await pad('R');
    assert.equal(await focus(),'rep:fixture:supply');
    await pad('A');
    await until("$('.hc-power')?.innerText.includes('Nova has no idle feed')");
    assert.equal(await read("!!$('[data-k^=supply-route-]')"),false);
    await choose('source');
    await choose('crew-10:supply');
    await until("$('.hc-power')?.innerText.includes('Resume orders to connect power')");
    assert.equal(await read("!!$('[data-k^=supply-route-]')"),false);
    assert.match(await read(menu+'.innerText'),/Juno · Producer/);
    assert.match(await content('.hc-power'),/Harbor.*Juno shares.*100 W → 250 W each · 0 W spare for Lumen.*187\.5 W each · 62\.5 W short/is);
    await read('f.pauseOrders(false)');
    await until("!!$('[data-k=supply-route-6-6]')");
    await capture('supply');
    const review=async()=>{
      await tap('supply-route-6-6');
      await until("!!$('.confirm-back .solid')");
      assert.match(await content('.confirm-back'),/Signing as Juno.*Harbor.*for Lumen.*Paused pilots stay paused.*still needs to start the rig/is);
    };
    await review();
    await capture('supply-review');
    await press('.confirm-back .ghost');
    await until("!$('.confirm-back')");
    for (const pause of ['f.pauseOrders(true)','f.pauseOnRead=true']) {
      await review();
      await read(pause);
      await press('.confirm-back .solid');
      await until("!$('.confirm-back') && $('.hc-power')?.innerText.includes('Resume orders to connect power')");
      assert.deepEqual(await read('[f.orders.length,x.txq.paused]'),[0,true]);
      await read('f.pauseOrders(false)');
      await until("!$('.hc-power')?.innerText.includes('Resume orders to connect power')");
      await tap('supply-refresh');
    }
    await review();
    await read("f.feed.destinationId='4-42'");
    await press('.confirm-back .solid');
    await until("$('.hc-power')?.textContent.includes('Connection unconfirmed')");
    await read("f.feed.destinationId=''");
    await tap('supply-refresh');
    await review();
    await read("f.switchRole(10,'bait')");
    await until("!$('.hc-power')");
    await press('.confirm-back .solid');
    await until("!$('.confirm-back')");
    assert.equal(await read(menu+'.innerText'),'Choose a supply pilot');
    assert.deepEqual(await read("[f.orders.length,x.wallet.active.playerId,x.replicants.paused(x.wallet.account(10)),x.replicants.paused(x.wallet.account(12))]"),
      [0,'1-340',true,false]);
    await read("f.switchRole(10,'productive'),x.replicants.set(x.wallet.active,{enabled:true})");
    await until("!$('.hrp-intent')?.innerText.includes('Orders off')");
    await choose('source');
    await choose('crew-10:supply');
    await tap('supply-route-6-6');
    await until("!!$('.confirm-back .solid')");
    assert.match(await content('.confirm-back'),/Lumen may start the rig automatically/is);
    await read("x.replicants.set(x.wallet.active,{enabled:false}),f.feeds=false,f.pauseOrders(true)");
    await until("!$('.hc-power')");
    await press('.confirm-back .solid');
    await until("!$('.confirm-back')");
    assert.equal(await read("f.orders.length"),0);
    await read("x.empire.players.get('1-613').substationId='4-42', x.empire.emit()");
    await until("!all('.hrp-proof').some(p=>p.innerText.includes('Mira'))");
    await read("f.station.connectionCapacityMaximum='170000'");
    await choose('crew-12:station');
    await until("$('.hrp-team').innerText.includes('station limit')");
    assert.doesNotMatch(await content(),/Enough power/);
    await read("x.empire.players.get('1-610').readAt=Date.now()-90000, x.empire.emit()");
    await until(`!$('[data-k="rep:crew-12:station"]')`);
    await read("x.empire.players.get('1-610').readAt=Date.now()");
    await read("x.empire.players.get('1-612').connectionCapacity=250000n, x.empire.emit()");
    await until("$('.hrp-intent')?.innerText.includes('Start Lasersword')");
    assert.doesNotMatch(await content(), /short to start/);
    assert.equal(await read('f.orders.length'),0);
    const resume=async index=>{
      await choose('crew-'+index+':resume');
      await until("!!$('.confirm-back .danger')");
      assert.match(await content('.confirm-back'),/shared orders OFF/i);
      await press('.confirm-back .danger');
      await until('!x.replicants.paused(x.wallet.account('+index+'))');
    };
    await read("f.shift('running')");
    await until("$('.hrp-work')?.innerText.includes('awaiting credit')");
    await choose('crew-12:pause');
    await until("x.replicants.paused(x.wallet.account(12)) && $('.hrp-intent')?.innerText.includes('Paused')");
    assert.match(await content(),/Lumen.*Lasersword · 2\/3 · Working · awaiting credit.*Paused/is);
    await choose('back');
    await choose('filter:work');
    assert.deepEqual(await read("all('.hrp-open strong').map(el=>el.innerText)"),['Lumen']);
    await read("f.shift('checking')");
    await until("$('.hrp-work')?.innerText.includes('power unverified')");
    assert.doesNotMatch(await content(),/Working|short to finish/);
    assert.doesNotMatch(await read("$('.notice-urgent')?.textContent || ''"),/Grid offline/);
    await read("f.shift('short')");
    await until("$('.hrp-work')?.innerText.includes('150 W short to finish')");
    assert.match(await read("$('.notice-urgent')?.textContent || ''"),/Grid offline · Lumen/);
    await choose('filter:exceptions');
    assert.match(await content(),/Power needed.*Lumen.*Paused.*150 W short to finish/is);
    await choose('crew-12:report');
    await choose('crew-12:station');
    await until("$('.hrp-team').textContent.includes('Shared station')");
    const reads=await read('f.reads');
    await read('f.join(90)');
    await sleep(250);
    assert.match(await content(),/3 connected.*500 W for Lumen/is);
    await read('f.join(41)');
    await until("$('.hrp-team').textContent.includes('Check the station and helper readings again')");
    assert.doesNotMatch(await content(),/500 W for Lumen/);
    assert.equal(await read('f.reads'),reads,'A new connection cannot silently fetch a fresh comparison');
    await choose('crew-12:station');
    await until("$('.hrp-team').textContent.includes('4 connected')");
    assert.equal(await read('f.reads'),reads+1);
    if (shots) await until("!$('.notice-urgent')?.textContent");
    await read("$('.hrp-id').scrollIntoView({block:'center',behavior:'instant'})");
    await capture('held-shift');
    // A fourth connection diluted the same 500 W feed. This review can
    // neither promise completion nor count the active draw a second time.
    await read('f.feeds=true,f.pauseOrders(false)');
    await choose('source');
    await choose('crew-10:supply');
    await tap('supply-route-6-6');
    await until("!!$('.confirm-back .solid')");
    const partial=await content('.confirm-back');
    assert.match(partial,/Signing as Juno.*212\.5 W each · 37\.5 W short for Lumen/is);
    assert.doesNotMatch(partial,/can finish|start the rig/i);
    await press('.confirm-back .ghost');
    await until("!$('.confirm-back')");
    await read('f.feeds=false,f.pauseOrders(true)');
    await choose('crew-10:shared');
    assert.match(await content(),/Juno.*Paused.*75 W short to start/is);
    assert.deepEqual(await read('[10,12].map(i=>x.replicants.paused(x.wallet.account(i)))'),[true,true]);
    assert.equal(await read('x.wallet.active.playerId'),'1-340');
    await choose('back');
    await choose('crew-12:report');
    await read("f.shift('restored')");
    await until("$('.hrp-work')?.innerText.includes('Working')");
    assert.doesNotMatch(await content(),/short to finish|Shared station/);
    await read("f.shift('credit')");
    await until("$('.hrp-work')?.innerText.includes('Step credited today')");
    assert.match(await content(),/Lumen.*Mining · Step credited today.*Paused/is);
    assert.doesNotMatch(await content(),/0\/3|payout|earned|Start Lasersword/i);
    await capture('paused-credit');
    await resume(12);
    await choose('back');
    await choose('jobs:productive');
    assert.equal(await read("all('.hrp-row').length"),2);
    await choose('group:all');
    assert.ok(await read(`!!$('[data-k="rep:group:pause"]')`));
    await choose('crew-7:report');
    assert.match(await content(),/Last attempt interrupted/);
    await tap('Back');
    assert.equal(await focus(),'rep:crew-7:report');
    await choose('crew-1:report');
    assert.equal(await read("all('.hrp-proof').length"),1);
    assert.match(await content(),/Outcome unknown.*will not be sent again/s);
    await capture('unknown');
    await choose('crew-1:identity');
    await until("$('.hc-identity').innerText.includes('1-601')");
    await choose('crew-1:identity');
    await content();
    await choose('next:crew-7');
    assert.match(await content(),/Zephyr.*Last attempt interrupted/s);
    await choose('next:crew-1');
    assert.match(await content(),/Kestrel.*Outcome unknown/s);
    await choose('crew-1:job');
    await pad('B');
    assert.equal(await focus(),'rep:crew-1:job');
    await pad('R');
    assert.equal(await focus(),'rep:crew-1:watch');
    await pad('A');
    await until("location.pathname.endsWith('/live/1-601') && !!$('.voyage[data-mode=watch]')");
    assert.equal(await read('x.wallet.active.playerId'),'1-340');
    await tap('Return to helpers');
    await until("$('.hrp-id')?.innerText.includes('Kestrel')");
    await pad('B');
    assert.equal(await focus(),'rep:crew-1:report');
    assert.equal(await read("all('.hrp-row').length"),2);
    assert.equal(await read(`!!$('[data-k="rep:group:pause"]')`),false,'A visit must never restore a bulk selection');
    await choose('jobs:all');
    await choose('filter:busy');
    assert.equal(await read("all('.hrp-row').length"),1);
    assert.match(await content(),/Vesper/);
    await choose('crew-2:report');
    assert.match(await content(),/Vesper.*open order.*Waiting/s);
    await read('f.ship(false)');
    await until("$('.hrp-work')?.innerText.includes('Gambit · Under construction')");
    await choose('crew-2:pause');
    await until("x.replicants.paused(x.wallet.account(2)) && $('.hrp-intent')?.innerText.includes('Paused')");
    await read('f.ship(true)');
    await until("$('.hrp-work')?.innerText.includes('Gambit · Built · Online')");
    assert.match(await content(),/Vesper.*Gambit · Built · Online.*Paused.*Gambit.*Complete/is);
    assert.doesNotMatch(await content('.hrp-intent'),/Start Gambit/);
    await capture('paused-ship');
    await resume(2);
    await choose('back');
    await choose('filter:waiting');
    await choose('crew-4:report');
    await choose('crew-4:refresh');
    await until("$('.hrp-result')?.innerText.includes('report updated')");
    await choose('crew-4:job');
    await choose('role:raider');
    assert.match(await content(),/Ember.*Raider.*Holding at home/is);
    assert.equal(await read("x.wallet.account(4).role"),'productive','A preview must not reassign the helper');
    await choose('assign');
    await until("!!$('.confirm-back')");
    assert.match(await content('.confirm-back'),/Ember.*Holding at home/s);
    await press('.confirm-back .danger');
    await until("$('.hrp-result')?.innerText.includes('Assigned as Raider')");
    assert.equal(await read('x.wallet.account(4).role'),'raider');
    assert.equal(await focus(),'rep:crew-4:job');
    await choose('back');
    assert.equal(await read("all('.hrp-row').length"),0);
    await choose('filter:paused');
    await choose('group:all');
    await choose('group:resume');
    await until("!!$('.confirm-back')");
    assert.match(await content('.confirm-back'),/Juno.*Producer.*Mira.*Producer.*Nova/s);
    await pad('B');
    assert.equal(await focus(),'rep:group:resume');
    await pad('A');
    await until("!!$('.confirm-back')");
    await read("f.switchRole(13,'bait')");
    await press('.confirm-back .danger');
    await until("$('.hrp-result')?.innerText.includes('1 of 2 saved')");
    assert.match(await content(),/Mira.*Helper changed.*Juno.*Pause removed/s);
    assert.deepEqual(await read("[10,13].map(i=>x.replicants.paused(x.wallet.account(i)))"),[false,true]);
    await capture('results');
    await choose('dismiss');
    await choose('crew-13:report');
    await choose('crew-13:watch');
    await until("!!$('.voyage[data-mode=watch]')");
    await read("f.switchRole(13,'raider')");
    await tap('Return to helpers');
    await until("$('.hrp-result')?.innerText.includes('roster changed')");
    assert.equal(await read("!!$('.hrp-id')"),false);
    await read('f.signup()');
    await until("$('.hrp-team')?.innerText.includes('Signup interrupted')");
    assert.match(await content(),/Orchid.*saved without standing orders/s);
    assert.equal(await read('x.replicants.roster.length'),14);
    assert.deepEqual(await read('[f.orders.length,x.txq.paused,x.replicants.doctrine.enabled]'),[0,true,false]);
    // Crew can outlive its permission lookup. Never enroll a different
    // signer or follow a stale choice after changing the text.
    if (!mobile) {
      await read(`(()=>{
        const local=window.fetch;
        window.fetch=(url,options)=>String(url).includes('/structs/permission/')?
          new Promise(resolve=>f.reply=()=>{delete f.reply;resolve(Response.json({permissionRecord:{value:1<<20}}));})
          :local(url,options);
        f.help=[];
        x.pow.help=(...args)=>f.help.push(args);
        x.navigate('/ops/proofs');
      })()`);
      const box='[data-k="crew:who"]';
      await until(`!!$('${box}')`);
      const enroll=async()=>{
        await read(`(()=>{const who=$('${box}');who.value='1-981';who.dispatchEvent(new Event('input'));
          who.nextElementSibling.click()})()`);
        await until('!!f.reply');
      };
      await enroll();
      await read('x.wallet.setActive(1),f.reply()');
      await sleep(250);
      assert.deepEqual(await read('f.help'),[],'a changed signer cancels a delayed permission check');
      await read('x.wallet.setActive(0)');
      await enroll();
      await read(`$('${box}').value='1-982',$('${box}').dispatchEvent(new Event('input')),f.reply()`);
      await sleep(250);
      assert.deepEqual(await read('f.help'),[],'a different guildmate needs a new choice');
      await enroll();
      await read('f.reply()');
      await until('f.help.length===1');
      assert.deepEqual(await read('f.help'),[['1-981',0]]);
      assert.equal(await read('f.orders.length'),0);
      // A second tab acts first. Click the old control as soon as this
      // document learns of the change, before Ops schedules its repaint.
      await read(`x.pow.save({enabled:false,autoSubmit:true})`);
      const previous=await read('x.txq.jobs');
      const stale=async (selector,key,value,expect)=> {
        await until(`$(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(expect)})`);
        return read(`(async()=>{
          const other=document.createElement('iframe');
          other.hidden=true;
          document.body.append(other);
          const name=${JSON.stringify(key)};
          const clicked=new Promise(resolve=>{
            const onStorage=e=>{
              if(e.key!==name)return;
              window.removeEventListener('storage',onStorage);
              const control=$(${JSON.stringify(selector)});
              if(!control?.textContent.includes(${JSON.stringify(expect)}))return resolve(false);
              control.click();
              resolve(true);
            };
            window.addEventListener('storage',onStorage);
          });
          other.contentWindow.localStorage.setItem(name,${value});
          const ok=await Promise.race([clicked,new Promise(r=>setTimeout(()=>r(false),3000))]);
          other.remove();
          return ok;
        })()`);
      };
      assert.ok(await stale('button[title="Finish work automatically when ready"]','structs.pow',
        'JSON.stringify({...x.pow.settings,autoSubmit:false})','Auto-submit on'));
      assert.equal(await read('x.pow.settings.autoSubmit'),false,'the second click must not restore automatic orders');
      // Stop the browser accepting a shared preference. A failure must
      // be visible here, and may not silently enable automatic orders.
      const failedSave=selector=>read(`(()=>{
        const set=Storage.prototype.setItem;
        Storage.prototype.setItem=()=>{throw Error('Storage full')};
        try {
          $('.toast')?.remove();
          $(${JSON.stringify(selector)}).click();
          return $('.toast.warn')?.textContent;
        } finally {Storage.prototype.setItem=set;}
      })()`);
      const auto='button[title="Finish work automatically when ready"]';
      await until(`$('${auto}')?.textContent.includes('Auto-submit off')`);
      assert.match(await failedSave(auto),/couldn’t save/i);
      assert.equal(await read('x.pow.settings.autoSubmit'),false);
      await read("x.txq.setPaused(false),x.navigate('/ops/queue')");
      assert.ok(await stale('button[title^="Pause signing"]','structs.txq.paused',"'1'",'Pause'));
      assert.deepEqual(await read('[x.txq.paused,f.orders.length,x.txq.jobs]'),[true,0,previous],
        'two attempts to pause keep the orders paused');
      await read('x.txq.setPaused(false)');
      await until(`!!$('button[title^="Pause signing"]')`);
      assert.match(await failedSave('button[title^="Pause signing"]'),/couldn’t save/i);
      await until("x.txq.paused && $('.ops-bar')?.textContent.includes('Paused in this tab only')");
      assert.equal(await read("localStorage.getItem('structs.txq.paused')"),null);
      assert.deepEqual(await read('[f.orders.length,x.txq.jobs]'),[0,previous]);
    }
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · 14 helpers, shared power, alerts, report, return, pad, interrupted signup and mixed batch result passed');
  } finally {await b.close();}
}

const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  await test(site,320,568,true);
  await test(site,1360,820,false);
} finally {await site.close();}
