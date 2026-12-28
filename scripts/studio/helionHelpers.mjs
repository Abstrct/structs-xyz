/** A large roster on the actual production build. All positions and previous
 * orders live only in this browser. No worker, signer or external requests. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep,PAD_STUB,padPress} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';

const shots=process.env.STUDIO_OPERATOR_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});

function install(extractor) {
  const {wallet,empire,txq,replicants,navigate}=window.__structs;
  const f=window.fixture,{p}=f;
  if (!txq.paused || p.address!=='fixture') throw Error('Offline commander required');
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
  window.fetch=async(request,init={})=>{
    const url=new URL(request.url || request,location.href);
    if (url.pathname!=='/structs/substation/4-41') return local(request,init);
    if ((init.method || request.method || 'GET')!=='GET') throw Error('Unexpected station order');
    f.reads++;
    return Response.json({Substation:{id:'4-41',owner:'0-5'},gridAttributes:f.station});
  };
  const actor=i=>wallet.accounts[i];
  const job=(index,status,extra={})=>({id:'local-'+index,status,source:'replicant',updatedAt:Date.now(),createdAt:Date.now(),
    label:'MsgPlanetExplore · 2-801 · slot 9',account:index,playerId:actor(index).playerId,signer:actor(index).address,
    msgs:[{typeUrl:'/structs.structs.MsgPlanetExplore',value:{}}],...extra});
  txq.jobs.push(job(1,'failed',{unknown:true}),job(1,'failed',{signer:'other',error:'Foreign power failure'}),
    job(2,'waiting'),job(5,'failed',{error:'Insufficient power'}),job(8,'success',{updatedAt:Date.now()-10000}));
  replicants.interruptions.set(actor(7).address,{owner:p.address,actor:actor(7),at:Date.now()});
  replicants.setPaused(wallet.active,[actor(10),actor(13)],true);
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
    await b.evaluate(`(${install})(${JSON.stringify(types[13])}); window.dispatchEvent(new Event('gamepadconnected'));`);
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
    await read("x.empire.players.get('1-613').substationId='4-42', x.empire.emit()");
    await until("!$('.hrp-team').innerText.includes('Mira')");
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
