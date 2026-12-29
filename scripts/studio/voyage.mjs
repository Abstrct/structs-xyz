/* Helion's live bridge, played with a local commander and captured messages.
 * Both the network and transaction queue are isolated from the real game. */
import {strict as assert} from 'node:assert';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';

function install() {
  const {live,store,empire,navigate}=window.__structs;
  const {p,day,unit}=window.fixture;
  live.height=p.readHeight;
  live.state='live';
  live.lastBlockAt=Date.now();
  p.ore=2;
  p.planet.Planet.name='Helion';
  const mora=structuredClone(p);
  Object.assign(mora,{playerId:'1-503',account:-1,name:'Mora',planetId:'2-81',fleetId:'9-504'});
  Object.assign(mora.planet.Planet,{id:mora.planetId,owner:mora.playerId,name:'Rill'});
  Object.assign(mora.fleet,{id:mora.fleetId,locationId:mora.planetId,owner:mora.playerId,commandStruct:'5-888'});
  const flagship=mora.structs.get('5-1');
  Object.assign(flagship,{id:'5-888',locationId:mora.fleetId});
  mora.structs=new Map([[flagship.id,flagship]]);
  empire.players.set(mora.playerId,mora);
  p.alpha=3000000n;
  p.planet.Planet.locationListCount='0';
  p.planet.Planet.locationListStart='';
  unit(14,{ambit:'water',slot:1});
  unit(15,{ambit:'land'});
  unit(19,{ambit:'land',slot:1,online:true});
  unit(4,{ambit:'space',online:true});
  unit(7,{ambit:'air',online:true});
  day(14,2,{online:false,attempt:'2',activationBlocker:'',solvedToday:false,submissionBlocker:'inactive',hasOre:true,underRaid:false,job:null});
  day(15,1,{online:false,attempt:'1',activationBlocker:'',solvedToday:false,submissionBlocker:'inactive',hasOre:true,underRaid:false,job:null});
  p.day.day='820';
  store.players.set(p.playerId,p);
  store.fleets.set(p.fleetId,p.fleet);
  for (const [id,name,planetId,fleetId,guildId] of [
    ['1-503','Mora','2-81','9-504','0-5'],['1-510','Vela','2-89','9-511','0-5'],['1-509','Lyra','2-82','9-506','0-6']]) {
    store.players.set(id,{id,name,planetId,fleetId,guildId});
    store.fleets.set(fleetId,{id:fleetId,owner:id,locationType:'planet',locationId:planetId,status:'onStation'});
  }
  const read=window.fetch;
  window.fetch=(r,o={})=>{
    if ((o.method || r.method || 'GET')!=='GET') throw Error('No network writes');
    const url=new URL(r.url || r,location.href);
    if (url.pathname==='/cosmos/tx/v1beta1/txs' && url.searchParams.get('query')?.startsWith('tx.height>') &&
        window.fixture.watchQueries) {
      const f=window.fixture;
      f.watchQueries.push(url.searchParams.get('query'));
      if (f.watchQueries.length===1) return Promise.resolve(new Response('',{status:503}));
      return new Promise(resolve=>{ f.resumeHistory=()=>{
        const amount='1',victimPlayerId=f.p.playerId,thiefPlayerId='1-510';
        resolve(Response.json({tx_responses:[{height:f.returnAt,txhash:'D'.repeat(64),code:0,
          timestamp:new Date().toISOString(),events:[{type:'structs.structs.EventOreTheft',
          attributes:[{key:'eventOreTheftDetail',value:JSON.stringify({amount,victimPlayerId,thiefPlayerId})}]}]}]}));
      }; });
    }
    if (url.pathname==='/cosmos/tx/v1beta1/txs')
      return Promise.resolve(Response.json({tx_responses:[],total:'0'}));
    if (new URL(r.url || r,location.href).pathname.endsWith('/structs/planet/2-81'))
      return Promise.resolve(Response.json(mora.planet));
    if (new URL(r.url || r,location.href).pathname==='/structs/player/'+p.playerId)
      return Promise.resolve(Response.json({Player:{id:p.playerId,planetId:p.planetId,substationId:'4-5'},
        gridAttributes:{capacity:String(p.capacity),load:String(p.load),structsLoad:String(p.structsLoad)}}));
    if (new URL(r.url || r,location.href).pathname==='/structs/substation/4-5')
      return Promise.resolve(Response.json({Substation:{id:'4-5'},gridAttributes:{connectionCapacity:String(p.connectionCapacity)}}));
    if (new URL(r.url || r,location.href).pathname.endsWith('/production/struct/5-14'))
      return Promise.resolve(Response.json({window:p.day,production:{...p.steps.get('5-14'),...window.fixture.change}}));
    return read(r,o);
  };
  window.touch=()=>{
    const p=window.fixture.p;
    live.height=++p.readHeight; p.readAt=live.lastBlockAt=Date.now();
    empire.emit();
  };
  navigate('/live');
}

const shots=process.env.STUDIO_VOYAGE_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
async function run(site,w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,init:'('+offline+')(); if(location.origin==='+JSON.stringify(site.base)+') localStorage.setItem("structs.muted","1");',
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=code=>b.evaluate(`(()=>{const $=s=>document.querySelector(s), x=window.__structs, f=window.fixture; return (${code})})()`);
  const wait=async code=>{
    for(let i=0;i<100;i++){const v=await read(code); if(v)return v; await sleep(80);}
    throw Error('Waiting for '+code+'\n'+await read('document.body.innerText.slice(0,700)')+'\n'+b.problems.join('\n'));
  };
  const patch=code=>b.evaluate(`(()=>{const {p,orders,clear}=window.fixture, {store,live,empire,wallet}=window.__structs; ${code}; window.touch()})()`);
  const click=async sel=>{
    const point=await wait(`(()=>{const el=$('${sel}'); if (!el) return; el.scrollIntoView({block:'nearest'});
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2; return el.contains(document.elementFromPoint(x,y))&&{x,y}})()`);
    if(mobile) {
      await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else for (const type of ['mousePressed','mouseReleased']) await b.send('Input.dispatchMouseEvent',{...point,type,button:'left',clickCount:1});
    await sleep(160);
  };
  const tap=key=>click('[data-k="'+key+'"]');
  const namesOnly=async()=>assert.doesNotMatch(await read("$('.voyage').innerText"),/\b\d+-\d+\b|\bslot\s*\d+\b/i);
  const frame=async id=>{
    await sleep(420);
    await namesOnly();
    if (shots) writeFileSync(shots+'/vy-'+id+'-'+w+'.jpg',await b.shot('jpeg',91));
    const clipped=await read(`[...document.querySelectorAll('.voyage :is(.hl-choice,.hl-text,.hl-head button,nav button,.hl-facts,.hl-event,.hl-pin)')].filter(el=>{const r=el.getBoundingClientRect();return r.width && (r.right>innerWidth+1||r.x< -1||r.top< -1||r.bottom>innerHeight+1)}).map(el=>el.textContent)`);
    assert.deepEqual(clipped,[],w+' '+id+' clipped '+clipped.join(','));
    const split=await read(`[...document.querySelectorAll('.vy-location .hl-tool>span:not(.hl-glyph)')]
      .filter(x=>x.getBoundingClientRect().height>24).map(x=>x.textContent)`);
    assert.deepEqual(split,[],w+' '+id+' split labels');
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${install})()`);
    await wait("!!$('.voyage[data-mode=command] [data-k=step-5-14]')");
    await frame('ready');
    const help=async()=>{
      for(const type of ['keyDown','keyUp']) await b.send('Input.dispatchKeyEvent',{type,key:'?',code:'Slash',modifiers:8});
    };
    await help();
    await wait("$('.guide-card')?.innerText.includes('Your orders here change your world')");
    assert.doesNotMatch(await read("$('.guide-card').innerText"),/proofs|receipts|\d+-\d+/);
    await help();
    await wait("!$('.guide-card')");
    // A fresh read replaces the object even when the visible choices are unchanged.
    await patch('window.fixture.p={...p};empire.players.set(p.playerId,window.fixture.p)');
    await sleep(480);
    assert.equal(await read('f.orders.length'),0);
    await patch('window.fixture.change={progress:0}');
    await tap('step-5-14');
    assert.equal(await read("!!$('.confirm-back')"),false);
    await sleep(350);
    assert.equal(await read('f.orders.length'),0,'new report blocks old decision');
    await patch('window.fixture.change={}');
    await tap('step-5-14');
    assert.equal(await read("!!$('.confirm-back')"),false,'Start mining issues directly');
    await wait('f.orders.length===1');
    assert.match(await read('f.orders[0].msgs[0].typeUrl'),/MsgStructActivate$/);
    assert.equal(await read('f.orders[0].msgs[0].value.structId'),'5-14');
    assert.equal(await read("f.orders[0].review.day"),'820');
    await wait("!$('[data-k=step-5-14]')");
    await wait("!$('.toast')");
    await patch(`const localKey=Object.keys(localStorage).find(k=>k.startsWith('xyz.voyage.v1:'));
      const then=Date.now()-86400000;
      localStorage.setItem(localKey.replace('xyz.voyage.v1:','structs.encounters.1:'),JSON.stringify([
        {id:'shot:'+'A'.repeat(64)+':2',at:then-5000,playerId:'1-509',name:'Lyra',title:'Incoming fire',line:'Lyra fired on 5-14.'},
        {id:'theft:'+'B'.repeat(64)+':1',at:then,playerId:'1-509',name:'Lyra',title:'Ore stolen',line:'Lyra took 1 ore from Nova.'},
        {id:'theft:'+'C'.repeat(64)+':0',at:then,playerId:'1-510',name:'Vela',title:'Ore stolen',line:'Vela took 3 ore from Nova.'}
      ]));
      clear();p.planet.Planet.locationListStart='9-506';p.planet.Planet.locationListCount='1';
      Object.assign(store.fleets.get('9-506'),{status:'away',locationId:p.planetId});
      Object.assign(p.steps.get('5-14'),{online:true,underRaid:true,
        job:{day:p.day.day,step:3,startHeight:String(p.readHeight),work:'1',challenge:'practice'},
        activationBlocker:'active',submissionBlocker:'under_raid'}); p.structs.get('5-14').online=true`);
    await wait("$('.voyage').dataset.report==='orbit'");
    await wait("$('.hl-event')?.textContent.includes('Lyra · Ore stolen')");
    await frame('orbit');
    // Lyra visited before. A fresh, unexplained loss belongs in the log,
    // not in her history. The live crisis still owns the main actions.
    const leave=async()=>{
      await wait("x.screens().live.returning?.last?.height===f.p.readHeight");
      await read("x.screens().live.returning.away()");
    };
    await leave();
    await patch('p.ore=1;window.fixture.watchQueries=[];window.fixture.returnAt=Number(p.readHeight)+1');
    await wait("$('.hl-event')?.textContent.includes('While away · Stored ore')");
    assert.ok(await read("$('.voyage').dataset.report==='orbit' && !!$('[data-k=Log].vy-new') && !!$('[data-k=engage]')"));
    await tap('notice');
    await wait("$('[data-k=return-orbit]')?.textContent.includes('Lyra over Helion')");
    assert.ok(await read("!$('[data-k=note-save],[data-k=return-intervention],[data-k=return-stand]')"));
    await wait("$('[data-k=return-status]')?.textContent.includes('Battle reports unavailable')");
    await patch('');
    await tap('return-status');
    await wait("$('[data-k=return-status]')?.textContent.includes('Looking for encounters')");
    assert.ok(await read("!$('button[data-k=return-status]') && f.watchQueries.length===2 && f.watchQueries[0]===f.watchQueries[1]"));
    await read("($('[data-k=return-orbit]').focus(),f.resumeHistory(),true)");
    await wait("$('.hl-drawer')?.innerText.includes('Vela took 1 ore')");
    assert.equal(await read("document.activeElement.dataset.k"),'return-orbit');
    assert.ok(await read("!$('.hl-drawer').innerText.includes('Lyra took 1 ore from Nova. Recorded') && f.orders.length===1"));
    assert.equal(await read("$('[data-k=return-orbit]').innerText.includes('Lyra over Helion')"),true);
    await namesOnly();
    if (shots) writeFileSync(shots+'/vy-watch-'+w+'.jpg',await b.shot('jpeg',91));
    await read('delete f.watchQueries');
    // A contradictory roster arriving during the tap must return to Now.
    await read("x.store.fleets.get('9-506').owner='1-510'");
    await tap('return-orbit');
    await wait("!$('.hl-drawer') && $('.voyage').dataset.tab==='now' && !$('[data-k=Log].vy-new')");
    assert.ok(await read("!x.screens().live.station && !x.screens().live.field"));
    await patch("store.fleets.get('9-506').owner='1-509'");
    await wait("$('.hl-event')?.textContent.includes('Lyra · Ore stolen')");
    await tap('notice');
    await wait("!!$('[data-k=note-save]')");
    await tap('Close');
    await tap('contact-orbit:2-80:9-506');
    await wait("$('.hl-dock').innerText.includes('Lyra')");
    await frame('contacts');
    assert.match(await read("$('.hl-dock').innerText"),/Lyra’s fleet is first in orbit over Helion/i);
    await tap('pilot-history');
    await wait("!!$('[data-k=note-save]')");
    await namesOnly();
    const encounters=await read("$('.hl-drawer').innerText");
    assert.match(encounters,/Lyra took 1 ore[\s\S]*Lyra fired on Lasersword/i);
    assert.doesNotMatch(encounters,/Vela/);
    await read("($('.vy-contact').parentNode.querySelector('input').value='Cover the mine first.',true)");
    await tap('note-save');
    await tap('Close');
    await tap('pilot-history');
    await wait("$('.hl-drawer input')?.value==='Cover the mine first.'");
    if (shots) writeFileSync(shots+'/vy-encounters-'+w+'.jpg',await b.shot('jpeg',91));
    await tap('note-clear');
    await wait("$('.hl-drawer input')?.value===''");
    await tap('Close');
    assert.equal(await read('f.orders.length'),1);
    await tap('tab-guild');
    await wait("$('.hl-dock')?.innerText.includes('Mora')");
    await wait("$('.hl-dock')?.innerText.toLowerCase().includes('rill')");
    await frame('guild');
    assert.match(await read("$('.hl-dock').innerText"),/Mora’s fleet is at home/i);
    assert.match(await read("$('.hl-dock').innerText"),/Rill/i);
    assert.doesNotMatch(await read("$('.hl-dock').innerText"),/Scout world/i);
    assert.ok(await read(`!!$('[data-k="/live/1-503/fleet"]')`));
    await tap('/live/1-503/fleet');
    await wait("$('.voyage[data-mode=watch]')?.dataset.tab==='fleet'");
    await namesOnly();
    assert.equal(await read("$('.vy-belt').hidden"),true,'a visit must not offer command of a guildmate’s fleet');
    if (shots) writeFileSync(shots+'/vy-formation-'+w+'.jpg',await b.shot('jpeg',91));
    await help();
    await wait("$('.guide-card')?.innerText.includes('This pilot keeps command')");
    assert.doesNotMatch(await read("$('.guide-card').innerText"),/Choose Build/);
    await click('.guide-card .guide-x');
    await tap('My bridge');
    await wait("$('.voyage[data-mode=command]')?.dataset.report==='mine' && x.screens().live.focus==='5-14'");

    assert.match(await read("$('.hl-event').innerText"),/Now/i);
    await tap('tab-now');
    await wait("$('.voyage').dataset.report==='orbit'");
    assert.equal(await read("f.orders.length"),1);
    // Losing a ship or installation opens its former position, even with
    // another space free. A different occupant wins a race with the tap.
    if (w===1360 || w===390) {
      const fleet=w===1360, id=fleet?'5-7':'5-19', spot=fleet?'fleet.air[0]':'planet.Planet.land[1]';
      const action=fleet?'return-berth':'return-pad', key=fleet?'9-123:air:0':'2-80:land:1';
      await leave();
      await patch(`window.fixture.absent=p.structs.get('${id}');p.structs.delete('${id}');p.${spot}=''`);
      await wait(`x.screens().live.returning.report?.vacancies?.[0]?.id==='${id}'`);
      await tap('Log');
      const label=await wait(`$('[data-k=${action}]')?.textContent`);
      assert.match(label,fleet?/View Air berth.*Skimmer/:/View Land pad.*Lookout/);
      await namesOnly();
      await read(`f.p.${spot}='5-987'`);
      await tap(action);
      await wait("!$('.hl-drawer') && $('.voyage').dataset.tab==='now' && !x.screens().live.field");
      await patch(`p.${spot}=''`);
      await tap('Log');
      await tap(action);
      await wait(`x.screens().live.field?.selected==='${key}' && !!$('[data-k=plan-${id.slice(2)}]')`);
      assert.equal(await read(`$('[data-k="pin-${key}"]')?.dataset.state`),'selected');
      assert.ok(await read("!$('.confirm-back,[data-k=commit-build]') && f.orders.length===1"));
      await frame(fleet?'empty-berth':'empty-pad');
      await tap('tab-now');
      await patch(`p.structs.set('${id}',window.fixture.absent);p.${spot}='${id}'`);
      await tap('Log');
      await wait("$('.hl-drawer')?.innerText.includes('Observation')");
      assert.equal(await read(`!!$('[data-k=${action}]')`),false,'a filled position leaves the log');
      await tap('Close');
    }
    await tap('tab-fleet');
    await frame('fleet');
    await tap('tab-home');
    await tap('Reports');
    await wait(`!!$('[data-k="5-15"]')`);
    await namesOnly();
    await tap('5-15');
    await wait("$('.voyage').dataset.report==='rig'");
    await leave();
    await patch("p.ore=4;p.fleet.status='away';p.fleet.locationId='2-82';p.structs.get('5-1').health=2");
    await wait("$('.hl-event')?.textContent.includes('Now')");
    assert.equal(await read("$('.voyage').dataset.report"),'rig','focus held during escalation');
    await tap('tab-now');
    await wait("!!$('[data-k=recall]')");
    await tap('recall');
    await click('.confirm-back button.ghost');
    assert.equal(await read('f.orders.length'),1);
    await tap('Log');
    await wait("$('.hl-drawer')?.innerText.includes('Observation')");
    await namesOnly();
    assert.doesNotMatch(await read("$('.hl-drawer').innerText"),/\b(proofs?|blocks?|receipts?|transactions?)\b/i);
    const checkHome=async()=>{
      await tap('return-orbit');
      await wait("x.screens().live.station?.exchange.planet===f.p.planetId && !!$('[data-k=Bridge]')");
      assert.ok(await read("!$('.confirm-back,[data-k=commit-fire],[data-k=commit-build]') && f.orders.length===1"));
      await tap('Bridge');
    };
    await checkHome();
    await tap('Bridge menu');
    await wait("!!$('.vy-stations')");
    await namesOnly();
    if (shots) writeFileSync(shots+'/vy-menu-'+w+'.jpg',await b.shot('jpeg',91));
    await tap('Standing priority');
    await tap('goal-fleet');
    assert.equal(await read("$('.voyage').dataset.report"),'orbit','emergency wins');
    if (w===1360) {
      await leave();
      await patch(`window.fixture.oldFlag=p.structs.get('5-1');p.structs.delete('5-1');
        Object.assign(p.fleet,{status:'onStation',locationId:p.planetId,commandStruct:''})`);
      await wait("$('.hl-event')?.textContent.includes('Flagship berth empty')");
      await tap('notice');
      await wait("!!$('[data-k=return-rebuild]')");
      assert.ok(await read("!!($('[data-k=return-orbit]').compareDocumentPosition($('[data-k=return-rebuild]')) & Node.DOCUMENT_POSITION_FOLLOWING)"));
      await checkHome();
      await patch(`p.structs.set('5-1',window.fixture.oldFlag);
        Object.assign(p.fleet,{status:'away',locationId:'2-82',commandStruct:'5-1'})`);
    }
    await patch("p.planet.Planet.locationListStart='';p.planet.Planet.locationListCount='0';Object.assign(p.steps.get('5-14'),{underRaid:false,submissionBlocker:''})");
    await wait("$('.voyage').dataset.report==='fleet'");
    await help();
    await wait("!!$('.guide-card')");
    await patch("wallet.active.playerId='1-501'; wallet.emit()");
    await wait("$('.voyage')?.dataset.mode==='watch'");
    assert.equal(await read("!!$('.guide-card')"),false,'losing command dismisses action tips');
    assert.equal(await read("!!$('[data-k=recall]')"),false);
    assert.equal(await read('f.orders.length'),1);
    // Leave the directory open while the public sky is still loading.
    // The pilot is at the far end of the list and moves twice during the search.
    await read('x.store.coreLoaded=false');
    await tap('pilot');
    await wait("!!$('[aria-label=\"Find a player\"]')");
    const query=`q=>{const el=$('.hl-drawer input[type=search]');el.focus();el.value=q;el.dispatchEvent(new Event('input'));}`;
    await read(`(${query})('Callisto')`);
    await wait("$('.hl-drawer').innerText.includes('Waiting for the public roster')");
    await read(`(()=>{
      const players=Array.from({length:16000},(_,i)=>({id:'1-'+(300000+i),name:'Cadet '+i,planetId:'2-'+(300000+i)}));
      const pilot=players.at(-1);
      Object.assign(pilot,{name:'Callisto',fleetId:'9-315999'});
      f.move=(status,locationId,owner=pilot.id)=>x.store.ingest({height:x.live.height,events:[{type:'EventFleet',
        data:{id:pilot.fleetId,owner,status,locationId,locationType:'planet'}}]});
      x.store.ingest({height:x.live.height,events:[{type:'EventPlanet',data:f.p.planet.Planet},
        {type:'EventPlanet',data:{id:pilot.planetId,owner:pilot.id,name:'Greenwater',status:'active'}}]});
      void x.store.hydrate({players,fleets:[],guilds:[]});
      f.move('away','2-81');
      f.move('onStation',pilot.planetId);
    })()`);
    const found=`$('[data-k="watch-1-315999"]')`;
    await wait(`${found}?.innerText.includes('Greenwater · Fleet at home')`);
    assert.equal(await read("document.activeElement.type"),'search');
    await read(`(()=>{const find=${query}; find('old search');find('greenwat')})()`);
    await read(`${found}.focus()`);
    await read("f.move('away',f.p.planetId)");
    await wait(`${found}?.innerText.includes('Fleet over Helion')`);
    await sleep(150);
    assert.equal(await read(`document.activeElement===${found}`),true,'fleet report preserves the selected pilot');
    await namesOnly();
    if (shots) writeFileSync(shots+'/vy-pilot-'+w+'.jpg',await b.shot('jpeg',91));
    await read("f.move('away',f.p.planetId,'1-509')");
    assert.equal(await read(`${found}.innerText.includes('Fleet over')`),false,'a mismatched owner loses the position');
    await read(`(${query})('2-315999')`);
    await wait(`${found}?.innerText.includes('Greenwater')`);
    await read(`(${query})('1-999991')`);
    await wait(`$('[data-k="watch-1-999991"]')?.textContent.includes('Watch this pilot')`);
    await read(`(${query})('')`);
    await wait(`document.querySelectorAll('.hl-drawer [data-k^="watch-"]').length===30`);
    assert.equal(await read('f.orders.length'),1);
    await read(`(${query})('late search')`);
    await read("x.navigate('/helion')");
    await wait("!!$('.hl-live') && !$('.voyage')");
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · production, stale review, queue, visitor, contacts, guild, fleet, log, priorities and account switch passed');
  } finally { await b.close(); }
}
const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  for(const view of [[1360,820,false],[390,844,true],[844,390,true],[320,568,true]]) await run(site,...view);
} finally { await site.close(); }
