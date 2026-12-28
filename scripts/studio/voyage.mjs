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
  p.alpha=3000000n;
  p.planet.Planet.locationListCount='0';
  p.planet.Planet.locationListStart='';
  unit(14,{ambit:'water',slot:1});
  unit(15,{ambit:'land'});
  unit(19,{ambit:'land',slot:1,online:true});
  unit(4,{ambit:'air',online:true});
  unit(7,{ambit:'space',online:true});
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
    if (new URL(r.url || r,location.href).pathname.endsWith('/production/struct/5-14'))
      return Promise.resolve(Response.json({window:p.day,production:{...p.steps.get('5-14'),...window.fixture.change}}));
    return read(r,o);
  };
  window.touch=()=>{
    p.readHeight++; live.height++; p.readAt=live.lastBlockAt=Date.now();
    empire.emit();
  };
  navigate('/live');
}

const shots=process.env.STUDIO_VOYAGE_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
async function run(site,w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,init:'('+offline+')();',
    flags:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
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
  const frame=async id=>{
    await sleep(420);
    if (shots) writeFileSync(shots+'/vy-'+id+'-'+w+'.jpg',await b.shot('jpeg',91));
    const clipped=await read(`[...document.querySelectorAll('.voyage :is(.hl-choice,.hl-text,.hl-head button,nav button,.hl-facts,.hl-event,.hl-pin)')].filter(el=>{const r=el.getBoundingClientRect();return r.width && (r.right>innerWidth+1||r.x< -1||r.top< -1||r.bottom>innerHeight+1)}).map(el=>el.textContent)`);
    assert.deepEqual(clipped,[],w+' '+id+' clipped '+clipped.join(','));
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${install})()`);
    await wait("!!$('.voyage[data-mode=command] [data-k=step-5-14]')");
    await frame('ready');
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
    await patch(`clear();p.planet.Planet.locationListStart='9-506';p.planet.Planet.locationListCount='1';
      Object.assign(store.fleets.get('9-506'),{status:'away',locationId:p.planetId});
      Object.assign(p.steps.get('5-14'),{online:true,underRaid:true}); p.structs.get('5-14').online=true`);
    await wait("$('.voyage').dataset.report==='orbit'");
    await frame('orbit');
    await tap('contact-orbit:2-80:9-506');
    await wait("$('.hl-dock').innerText.includes('Lyra')");
    await frame('contacts');
    await tap('tab-guild');
    await wait("$('.hl-dock')?.innerText.includes('Mora')");
    await frame('guild');
    await tap('tab-fleet');
    await frame('fleet');
    await tap('tab-home');
    await tap('Reports');
    await tap('5-15');
    await wait("$('.voyage').dataset.report==='rig'");
    await patch("p.ore=4;p.fleet.status='away';p.fleet.locationId='2-82'");
    await wait("$('.hl-event')?.textContent.includes('Now')");
    assert.equal(await read("$('.voyage').dataset.report"),'rig','focus held during escalation');
    await tap('tab-now');
    await wait("!!$('[data-k=recall]')");
    await tap('recall');
    await click('.confirm-back button.ghost');
    assert.equal(await read('f.orders.length'),1);
    await tap('Log');
    await wait("$('.hl-drawer')?.innerText.includes('Observation')");
    assert.doesNotMatch(await read("$('.hl-drawer').innerText"),/\b(proofs?|blocks?|receipts?|transactions?)\b/i);
    await tap('Close');
    await tap('Bridge menu');
    await tap('Standing priority');
    await tap('goal-fleet');
    assert.equal(await read("$('.voyage').dataset.report"),'orbit','emergency wins');
    await patch("p.planet.Planet.locationListStart='';p.planet.Planet.locationListCount='0';p.steps.get('5-14').underRaid=false");
    await wait("$('.voyage').dataset.report==='fleet'");
    await patch("wallet.active.playerId='1-501'; wallet.emit()");
    await wait("$('.voyage')?.dataset.mode==='watch'");
    assert.equal(await read("!!$('[data-k=recall]')"),false);
    assert.equal(await read('f.orders.length'),1);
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
