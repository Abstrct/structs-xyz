/** Two specialist round trips. The test-only lobby captures responses in
 * memory. No signing keys, network writes or real helper registrations. */
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'vite';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline, setup, types } from './landfall.mjs';
import { installTactics } from './bridgeFixture.mjs';

const shots=process.env.STUDIO_OPERATOR_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});

function installCoverage(comms,newRoom) {
  const f=window.fixture,{store,txq}=window.__structs;
  if (!txq.paused || f.p.address!=='fixture') throw Error('Local commander required');
  const me='@1-340:chat.invalid',vela='@1-510:chat.invalid',lyra='@1-509:chat.invalid',alias='#guild:chat.invalid';
  const room=newRoom('!guild:chat.invalid','join');
  for (const userId of [me,vela,lyra]) room.members.set(userId,{userId,membership:'join'});
  f.posts=[];
  f.receive=(id,sender,action,replyTo)=>{
    room.timeline.push({id:'$'+id,sender,body:'Guild Watch · '+action,replyTo,kind:'text',msgtype:'m.text',ts:Date.now()});
    room.rev++;
    comms.emitChange(null);
  };
  Object.assign(comms,{
    state:'live',session:{account:f.p.address,user_id:me,guildId:f.p.guildId,access_token:'fixture',expires_at:null},
    guildLobby:()=>alias,roomByAlias:name=>name===alias?room:null,autoSignIn:()=>{},
    send:async(id,msg)=>{
      if (id!==room.id) throw Error('Wrong lobby');
      f.posts.push(msg);
      f.receive('reply'+f.posts.length,me,msg.body.slice('Guild Watch · '.length),msg.replyTo?.eventId);
    }
  });
  f.replaceSession=()=>{comms.session={...comms.session};comms.emitChange(null);};
  store.players.get('1-510').guildId=f.p.guildId;
  store.players.get('1-509').guildId=f.p.guildId;
  store.memberCounts=undefined;
  store.planets.set('2-89',{id:'2-89',name:'Rill',owner:'1-510'});
  store.planets.set('2-82',{id:'2-82',name:'Inlet',owner:'1-509'});
  const end=min=>new Date(Date.now()+min*60000).toISOString().slice(0,19).replace('T',' ')+' UTC';
  f.receive('power',vela,'Power needed · 0-5 · 2-89 · 5-771 · day 11 · until '+end(8));
  f.receive('offer',lyra,'I can help','$power');
  f.receive('withdraw',lyra,'Standing down','$power');
  f.receive('scout',vela,'Scout orbit · 0-5 · 2-89 · until '+end(15));
  f.receive('report',lyra,'Check my report','$scout');
  f.receive('escort',lyra,'Escort design · 0-5 · 2-82 · until '+end(3));
  f.receive('pledge',vela,'I can help','$escort');
  f.newReport=()=>f.receive('update',lyra,'Check my report','$power');
  f.observation={window:{height:'1001',day:'11',deadline:String(Math.ceil(Date.now()/1000)+2000)},
    production:{structId:'5-771',playerId:'1-510',planetId:'2-89',kind:2,required:6,progress:5,
      online:false,underRaid:true,solvedToday:false}};
  f.admission=()=>{
    // The next shift on Rill needs the same station as a new recruit.
    // An officer may approve once, via an in-memory recorder only.
    if (!txq.paused || txq.jobs.length || f.orders.length) throw Error('Expected an empty offline queue');
    const pilot=store.players.get('1-510');
    pilot.substationId='4-5';
    room.members.set(vela,{userId:vela,membership:'join'});
    f.receive('closed',vela,'Call closed','$power');
    f.receive('urgent',vela,'Power needed · 0-5 · 2-89 · 5-771 · day 12 · until '+end(8));
    f.observation.window.day='12';
    Object.assign(f.observation.production,{solvedToday:false,progress:5,nextStep:6,attempt:'7',
      hasOre:true,job:null,activationBlocker:'',submissionBlocker:'inactive'});
    const grid=f.admissionGrid={capacity:'350000',load:'0',structsLoad:'0'};
    f.permissions=String(512+2048);
    f.signing=here=>{
      if (here) delete txq.signerHere;
      else Object.defineProperty(txq,'signerHere',{value:false,configurable:true});
    };
    const feed={id:'6-4',controller:f.p.playerId,sourceObjectId:f.p.playerId,destinationId:'',type:'static'};
    const reads={
      '/structs/allocation':{Allocation:[feed]},'/structs/allocation/6-4':{Allocation:feed,gridAttributes:{power:'400000'}},
      '/structs/fleet-depot/by-substation/4-5':f.depotFeed={depots:[{
        depot:{id:'12-5',substationId:'4-5',listings:[{typeId:'9',stock:'1',ask:'10',bid:'1',maximum:'1'}]},
        supply:'300000',draw:'300000',height:'120',guildId:'0-5',denom:'uguild.0-5',vaultAddress:'structs1fixture',
        fills:[{typeId:'9',bidQuantity:'0',askQuantity:'1'}]}]},
      '/structs/player/1-510':{Player:pilot,gridAttributes:grid},
      '/structs/owner/1-510/reactor-diversity':{stored:{ownerId:pilot.id},storedCapacity:grid.capacity,
        usablePrimaryCapacity:'225000',infusionInventoryComplete:true},
      '/structs/planet/2-89':{Planet:{id:'2-89',name:'Rill',owner:pilot.id,status:'active',
        land:['5-771'],water:[],locationListStart:'',locationListCount:'0'}},
      '/structs/player/1-620':{Player:{id:'1-620',name:'Nimbus',planetId:'2-400',substationId:'4-7'},
        gridAttributes:{capacity:'0',load:'0',structsLoad:'195000'}},
      '/structs/substation/4-5':{Substation:{id:'4-5',owner:f.p.playerId,name:'Harbor',deletion_pending:false},
        gridAttributes:{capacity:'1000000',load:'0',connectionCount:'3',connectionCapacityMaximum:'0',connectionCapacity:'300000'}},
    };
    const read=window.fetch;
    window.fetch=async(r,o={})=>{
      if ((o.method || r.method || 'GET')!=='GET') throw Error('Unexpected write');
      const path=new URL(r.url || r,location.href).pathname;
      if (f.handoff && path==='/structs/player/1-620') {f.handoff=false;f.signing(false);}
      if (path.endsWith('/blocks/latest')) return Response.json({block:{header:{height:'1001',time:new Date().toISOString()}}});
      const value=reads[path];
      return value ? Response.json(value):read(r,o);
    };
    txq.enqueue=(msg,{review})=>{f.orders.push({msg,review});return {id:'local'};};
    f.accepted=()=>{
      const [{msg,review}]=f.orders;
      Object.assign(reads['/structs/player/1-620'].Player,{guildId:f.p.guildId,guildRank:'10',substationId:'4-5'});
      Object.assign(reads['/structs/substation/4-5'].gridAttributes,{connectionCount:'4',connectionCapacity:'225000'});
      reads['/structs/guild_membership_application']={GuildMembershipApplication:[]};
      // The pilot's actual need has already moved on from the forecast.
      grid.load='2000';
      for (const settle of txq.doneL) settle({id:'local',review,account:f.p.account,signer:f.p.address,
        msgs:[msg],status:'success',label:'Approve Nimbus',updatedAt:Date.now()});
    };
    txq.paused=false;
    f.home(false);
  };
  f.home(false);
}

function install() {
  const { wallet, empire, txq, navigate } = window.__structs;
  const f = window.fixture, { p } = f;
  if (!txq.paused || p.address !== 'fixture') throw Error('Fixture commander required');
  f.home(false);
  const guild = { id: p.guildId, owner: p.playerId, entryRank: '10', entrySubstationId: '4-5',
    joinInfusionMinimumBypassByRequest: 'permissioned' };
  const request = { playerId: '1-620', guildId: p.guildId, joinType: 'request', registrationStatus: 'proposed', proposer: '1-620' };
  f.permissions = '512';
  const read = window.fetch;
  window.fetch = async (r, options = {}) => {
    if ((options.method || r.method || 'GET') !== 'GET') throw Error('Unexpected write');
    switch (new URL(r.url || r, location.href).pathname) {
      case '/structs/production/struct/5-771': return Response.json(f.observation);
      case '/structs/production/player/1-510':
        return Response.json({window:f.observation.window,refine:f.observation.production});
      case '/structs/guild/0-5': return Response.json({ Guild: guild });
      case '/structs/address/fixture': return Response.json({ address: p.address, playerId: p.playerId, permissions: f.permissions });
      case '/structs/guild_membership_application': return Response.json({ GuildMembershipApplication: [request] });
      case '/structs/guild_membership_application/0-5/1-620': return Response.json({ GuildMembershipApplication: request });
      default: return read(r, options);
    }
  };

  wallet.active.role = 'primary';
  for (const [index, role] of [[1, 'productive'], [2, 'raider']]) {
    const address = 'fixture-' + index, playerId = '1-34' + index, planetId = '2-9' + index, fleetId = '9-9' + index;
    const name=index===1?'Kestrel':'Vesper';
    wallet.accounts.push({ index, role, playerId, address, label: name });
    empire.players.set(playerId, { ...p, playerId, address, account: index, name, planetId, fleetId, structs: new Map(),
      planet: { Planet: { id: planetId, owner: playerId, status: 'active' }, gridAttributes: { ore: '2' } },
      fleet: { id: fleetId, owner: playerId, locationId: planetId, status: 'onStation' } });
  }
  navigate('/live');
}

async function run(site, w, h, mobile, joined) {
  const b = await openBrowser({ w, h, mobile, dpr: 1 }, { siteBase: site.base, init: '(' + offline + ')();',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = expr => b.evaluate(`(() => {const $ = s => document.querySelector(s), f = window.fixture, x = window.__structs; return (${expr})})()`);
  async function until(expr) {
    for (const end = Date.now() + 30000; Date.now() < end; await sleep(80)) {
      assert.deepEqual(b.problems, []);
      const result = await read(expr);
      if (result) return result;
    }
    throw Error(expr + '\n' + await read('document.body.innerText.slice(-1200)'));
  }
  async function press(selector) {
    const point = await until(`(async () => {
      const el = $(${JSON.stringify(selector)});
      if (!el || el.disabled) return;
      // Pausing a helper triggers a deferred roster repaint. Let it finish
      // before pressing so the same button receives both down and up.
      if (el.closest('.ops-page') && window.__structs.screens().ops.timer) return;
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      await new Promise(requestAnimationFrame);
      if (!el.isConnected || el.disabled) return;
      const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      return el.contains(document.elementFromPoint(x,y)) && { x, y };
    })()`);
    if (mobile) {
      await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    }
  }
  const tap = key => press('[data-k="' + key + '"]');
  const named=async selector=>{
    const content=await read('$('+JSON.stringify(selector)+').innerText');
    assert.doesNotMatch(content,/\b\d+-\d+\b|\bslot \d+\b/i,selector+' exposes a reference');
    return content;
  };
  const review=async()=>{
    await until("$('.confirm-back')?.innerText.includes('Kestrel')");
    assert.match(await read("$('.confirm-back details').textContent"),/1-341/);
    return named('.confirm-back');
  };
  const view=async(name,orders=0)=>{
    await sleep(250);
    assert.ok(await read("location.pathname.endsWith('/live') && !!$('.voyage[data-mode=command] .hl-drawer')"));
    assert.ok(await read("$('.hl-drawer').scrollWidth <= $('.hl-drawer').clientWidth + 1"),name+' overflows at '+w);
    await named('.hl-drawer');
    assert.equal(await read("f.orders.length"),orders);
    if(shots)writeFileSync(shots+'/'+name+'-'+w+'.jpg',await b.shot('jpeg',90));
  };
  async function joinedLobby() {
    await read('window.installCoverage()');
    await tap('crew-Coverage');
    await until("document.querySelectorAll('.hc-world').length===2");
    assert.match(await named('.hc-crew'),/2 calls unfilled.*Rill.*Power needed.*Lyra stood down.*Scout orbit.*Report only.*Inlet.*Vela volunteered/s);
    await view('coverage');
    await tap('crew-unfilled');
    await tap('crew-filter-Power needed');
    assert.equal(await read("document.querySelectorAll('.hc-call').length"),1);
    await tap('crew-read-$power');
    await tap('crew-rig-check');
    await until("$('.hc-rig')?.innerText.includes('Raid holds')");
    assert.match(await named('.hc-card'),/From Vela.*No volunteer.*Lyra.*Standing down.*Greybox.*5\/6/s);
    await view('call');
    await tap('crew-compare');
    assert.match(await named('.hc-card'),/Your colony.*free.*Replying sends no power/);
    await tap('crew-compare');
    await tap('crew-$power-I can help');
    await until("!!$('.confirm-back')");
    assert.match(await named('.confirm-back'),/Nova.*Vela.*Rill/s);
    await read('f.newReport()');
    await press('.confirm-back button.solid');
    await until("!$('.confirm-back') && $('.hc-card')?.innerText.includes('Lyra · Check my report')");
    assert.match(await named('.hc-card'),/Call or access changed/);
    assert.equal(await read('f.posts.length'),0,'a changed request must be reviewed again');
    await tap('crew-$power-I can help');
    await press('.confirm-back button.solid');
    await until("$('.hc-card')?.innerText.includes('You · I can help')");
    assert.deepEqual(await read('f.posts.map(m=>m.replyTo.eventId)'),['$power']);
    assert.match(await named('.hc-rig'),/Raid holds/,'a volunteer cannot credit a step');
    await tap('crew-$power-watch');
    await until("location.pathname.endsWith('/live/1-510') && !!$('.voyage[data-mode=watch]')");
    assert.equal(await read("x.wallet.active.playerId"),'1-340');
    await read("Object.assign(f.observation.production,{underRaid:false,solvedToday:true,progress:0}),f.home(false)");
    await tap('Return to call');
    await until("$('.hc-card')?.innerText.includes('You · I can help')");
    await tap('crew-rig-check');
    await until("$('.hc-rig')?.innerText.includes('Step credited today')");
    await view('result');
    await tap('crew-back');
    assert.ok(await read("$('.hc-crew').innerText.includes('No calls match')"),'preserve the filters and move filled requests out');
    await tap('crew-mine');
    assert.match(await named('.hc-crew'),/My watch · 1.*Rill.*You volunteered/s);
    assert.equal(await read("document.querySelectorAll('.hc-call').length"),1);
    await view('my-watch');
    await tap('crew-read-$power');
    await tap('crew-$power-watch');
    await until("location.pathname.endsWith('/live/1-510') && !!$('.voyage[data-mode=watch]')");
    await read('f.home(false)');
    await tap('Return to call');
    await tap('crew-back');
    assert.equal(await read("$('[data-k=crew-mine]')?.ariaPressed"),'true','Follow my offer after visiting the other shore');
    await tap('crew-unfilled');
    await tap('crew-filter-Power needed');
    await tap('crew-read-$scout');
    await tap('crew-chart');
    await tap('open-request');
    await until("$('.hc-card')?.innerText.includes('Scout orbit')");
    await tap('crew-$scout-watch');
    await until("location.pathname.endsWith('/live/1-510') && !!$('.voyage[data-mode=watch]')");
    await read('f.replaceSession(),f.home(false)');
    await tap('Return to call');
    await until("$('.hc-crew')?.innerText.includes('original call is unavailable')");
    assert.equal(await read('f.posts.length'),1);
    assert.deepEqual(await read('[f.orders.length,x.txq.paused]'),[0,true]);
    await tap('crew-back');
    await read('f.admission()');
    await tap('crew-Members');
    const otherTab=async()=>{
      await until("!$('.confirm-back') && $('.hc-crew')?.innerText.includes('where you unlocked your commander')");
      assert.match(await named('.hc-status'),/Vela’s Greybox/);
      assert.deepEqual(await read('[f.orders.length,x.txq.signerHere]'),[0,false]);
    };
    await until('x.txq.signerHere');
    await read('f.signing(false)');
    await tap('crew-approve-1-620');
    await otherTab();
    // A denial has no supply consequences and needs no local call evidence.
    await tap('crew-deny-1-620');
    await until("!!$('.confirm-back .danger')");
    assert.match(await named('.confirm-back'),/Deny Nimbus/i);
    await press('.confirm-back .ghost');
    await read('f.signing(true)');
    // Repeat with another tab taking over during the final station check.
    await tap('crew-approve-1-620');
    await until("!!$('.confirm-back button.solid')");
    await read('f.handoff=true');
    await press('.confirm-back button.solid');
    await otherTab();
    await read('f.signing(true)');
    await tap('crew-approve-1-620');
    await until("!!$('.confirm-back button.solid')");
    assert.match(await named('.confirm-back'),/Nimbus.*Harbor.*300\sW.*225\sW.*30\sW free.*Vela’s Greybox at startup · 25 W spare → 50 W short.*75 W short.*sabotaged/s);
    await view('shared-station');
    await read("f.admissionGrid.load='1000'");
    await press('.confirm-back button.solid');
    await until("!$('.confirm-back') && $('.hc-crew')?.innerText.includes('power or rights changed')");
    assert.equal(await read('f.orders.length'),0,'Recheck Vela even when the station and applicant are unchanged');
    await tap('crew-refresh');
    await tap('crew-approve-1-620');
    await until("!!$('.confirm-back button.solid')");
    assert.match(await named('.confirm-back'),/Vela’s Greybox at startup · 24 W spare → 51 W short/);
    await read('f.depotFeed.depots=[]');
    await press('.confirm-back button.solid');
    await until("!$('.confirm-back') && $('.hc-crew')?.innerText.includes('power or rights changed')");
    assert.equal(await read('f.orders.length'),0,'Depot exposure changed while deciding');
    await tap('crew-refresh');
    await tap('crew-approve-1-620');
    await until("!!$('.confirm-back button.solid')");
    assert.doesNotMatch(await named('.confirm-back'),/sabotaged/);
    await press('.confirm-back button.solid');
    await until('f.orders.length===1');
    await read('x.txq.paused=true');
    const [record]=await read('f.orders');
    assert.equal(record.msg.typeUrl,'/structs.structs.MsgGuildMembershipRequestApprove');
    assert.equal(record.msg.value.playerId,'1-620');
    assert.doesNotMatch(JSON.stringify(record),/chat.invalid|Vela|\$urgent|5-771|1-510/,'The order carries no call or caller');
    assert.equal(await read("!!$('[data-k=crew-affected]')"),false);
    await read('f.accepted()');
    await until("!!$('[data-k=crew-affected]')");
    assert.match(await named('.hc-crew'),/Nimbus joined .*Check Vela’s Greybox.*No open requests/is);
    await view('member-joined',1);
    await tap('crew-affected');
    await until("$('.hc-power')?.innerText.includes('52 W short')");
    assert.match(await named('.hc-card'),/From Vela.*Harbor.*4 connected.*225\sW.*52 W short.*Another 232\sW/s);
    assert.match(await named('.hc-power'),/315 W each · 38 W spare for Vela.*252 W each · 25 W short for Vela/s);
    assert.match(await named('.hc-power'),/Resume orders to connect power/);
    assert.equal(await read("!!$('[data-k=supply-route-6-4]')"),false);
    await read('x.txq.paused=false,x.empire.emit()');
    await until("!!$('[data-k=supply-route-6-4]')");
    await view('member-power',1);
    await tap('supply-route-6-4');
    await until("!!$('.confirm-back button.solid')");
    assert.match(await named('.confirm-back'),/Connect 400 W.*Harbor.*38 W spare for Vela.*Vela still needs to start the rig/is);
    await press('.confirm-back button:not(.solid)');
    await read('x.txq.paused=true');
    assert.deepEqual(await read('[f.posts.length,x.txq.jobs.length,f.orders.length]'),[1,0,1]);
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · isolated lobby fixture · grouped calls, volunteer, visit, credit, chart, session and rechecked shared station passed');
  }
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    await b.send('Page.navigate', { url: site.base + '/command' });
    await until("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); (${install})();`);
    await until("!!$('.voyage[data-mode=command]')");
    await tap('Bridge menu');
    await tap('crew');
    await until("!!$('[data-k=crew-chart]')");
    if (joined) return await joinedLobby();
    await view('guild');
    await tap('crew-Members');
    await until("$('.hc-crew')?.textContent.includes('Guild owner')");
    assert.ok(await read("$('.hc-crew').scrollWidth <= $('.hc-crew').clientWidth + 1"), 'Crew overflows at ' + w);
    assert.match(await named('.hc-crew'), /New recruit.*Rank 10.*Guild entry station/s);
    assert.match(await read("$('.hc-crew').textContent"), /Orders paused/);
    await press('.hc-identity summary');
    await until("$('.hc-identity')?.innerText.includes('1-620')");
    await press('.hc-identity summary');
    await read("x.store.players.set('1-620',{id:'1-620',name:'Nimbus',planetId:'2-400'}) && true");
    await tap('crew-refresh');
    await until("$('.hc-applicant')?.innerText.includes('Nimbus') && !!$('[data-k=crew-watch-1-620]')");
    await view('officer');
    await read("f.permissions = '1'");
    await tap('crew-refresh');
    await until("$('.hc-crew')?.textContent.includes('View only')");
    assert.equal(await read("!!$('[data-k^=crew-approve]')"), false);
    await named('.hc-crew');
    await tap('Close');

    await tap('Bridge menu');
    await tap('Replicants');
    await until("document.querySelectorAll('.hrp-id').length===2");
    await view('crew');
    assert.match(await read("$('.hrp-intent').textContent"),/Orders off.*Send 1 g to Nova/);
    await tap('rep:fixture-1:job');
    await tap('rep:role:raider');
    await until("!!$('[data-k=\"rep:assign\"]')");
    await view('job');
    await tap('rep:assign');
    await review();
    await press('.confirm-back button.ghost');
    await until("!$('.confirm-back')");
    assert.equal(await read('x.replicants.roster[0].role'),'productive');
    await tap('rep:cancel');
    await tap('rep:fixture-1:pick');
    await tap('rep:group:pause');
    await until("$('.hrp-result')?.textContent.includes('Kestrel · Paused')");
    await tap('rep:filter:paused');
    await until("document.querySelectorAll('.hrp-id').length===1");
    await view('hold');
    await tap('rep:fixture-1:resume');
    assert.match(await review(),/keep 2 g.*send the excess to Nova each time it exceeds 0.1 g/);
    await press('.confirm-back button.ghost');
    await until("!$('.confirm-back')");
    await tap('rep:tab:foundry');
    await tap('rep:role:bait');
    await until("$('.hrp-team')?.textContent.includes('Mines and holds ore')");
    await view('foundry');
    await tap('rep:tab:orders');
    await view('orders');
    await tap('rep:orders');
    await until("$('.confirm-back')?.textContent.includes('Shared orders ON')");
    await named('.confirm-back');
    await press('.confirm-back button.ghost');
    await until("!$('.confirm-back')");
    assert.deepEqual(await read('x.replicants.roster.map(a=>x.replicants.paused(a))'),[true,false]);
    await tap('rep:advanced');
    await until("document.querySelectorAll('.rep-helper').length === 2");
    assert.ok(await read("$('.ops-page').scrollWidth <= $('.ops-page').clientWidth + 1"), 'Helpers overflow at ' + w);
    assert.match(await named('.rep-helper'), /Send 1 alpha to Nova/);
    assert.match(await read("$('.foundry').textContent"), /No delegation/);
    await tap('rep:filter:paused');
    await until("document.querySelectorAll('.rep-helper').length === 1");
    assert.match(await named('.rep-helper'), /Kestrel/i);
    await tap('rep:group:all');
    await tap('rep:group:resume');
    assert.match(await review(),/keep 2 g.*send the excess to Nova each time it exceeds 0.1 g/);
    await press('.confirm-back button.ghost');
    await until("!$('.confirm-back')");
    await press('.ops-page a[href="/live"]');
    await until("!!$('.voyage[data-mode=command]')");
    await tap('Bridge menu');
    await tap('Replicants');
    await tap('rep:fixture-1:watch');
    await until("location.pathname.endsWith('/live/1-341') && !!$('.voyage[data-mode=watch]')");
    assert.equal(await read('x.wallet.active.playerId'),'1-340');
    await tap('Return to helpers');
    await until("!!$('.voyage[data-mode=command] .hrp-team') && !!$('[data-k=\"rep:fixture-1:watch\"]')");
    assert.match(await named('.hrp-id'),/Kestrel/);
    assert.equal(await read('document.querySelectorAll(".hrp-id").length'),1,'The same helper report must reopen');
    await tap('Close');
    await until("!$('.hl-drawer')");
    // Only a read model. Workers and signing stay paused. A second pilot's
    // task must never be shown in the commander's order list.
    await read(`(() => {
      f.unit(14,{ambit:'land',online:true});
      const task={id:'mine-demo',kind:'mine',objectId:'5-14',step:2,steps:3,
        playerId:f.p.playerId,account:0,status:'idle',deadline:Date.now()/1000+7200};
      Object.defineProperty(x.pow,'active',{configurable:true,value:[task,{...task,playerId:'1-341',account:1}]});
      return true;
    })()`);
    await read('x.txq.setPaused(true)');
    const cues = '[data-k="play-orders"],.hl-tools [data-k="Orders"]';
    const shortcuts = `[...document.querySelectorAll('${cues}')].map(b=>[b.getAttribute('aria-label'),b.title])`;
    await until(`${shortcuts}.length===2 && ${shortcuts}.every(([label,tip])=>label==='Orders' && tip.includes('paused'))`);
    await tap('play-orders');
    await until("!!$('[data-k=inspect-mine-demo-5-14]')");
    assert.equal(await read("document.querySelectorAll('.ho-orders [data-k^=inspect-]').length"),1);
    assert.match(await named('.ho-orders'),/Lasersword · Mining 2\/3 · Land/);
    await tap('resume');
    await until("$('.confirm-back')?.innerText.includes('every commander')");
    assert.equal(await read('x.txq.paused'),true,'resume still needs approval');
    await press('.confirm-back button.danger');
    await until(`!x.txq.paused && !$('.confirm-back') && ${shortcuts}.every(([label,tip])=>label===tip)`);
    assert.deepEqual(await read('x.replicants.roster.map(a => x.replicants.paused(a))'), [true, false]);
    // Another document on this origin pauses all orders. Let the browser
    // deliver a real storage event while the original drawer stays open.
    await read(`(() => {
      const other = document.createElement('iframe');
      other.hidden = true;
      document.body.append(other);
      other.contentWindow.localStorage.setItem('structs.txq.paused', '1');
      other.remove();
      return true;
    })()`);
    await until("x.txq.paused && !!$('.ho-orders [data-k=resume]')");
    // Keep the queue and work card consistent when another tab pauses
    // just before dispatch. Only expose a display row for this repaint.
    const paused=await read(`(()=>{
      const q=x.txq,t=x.pow.active[0];
      if (!q.paused || q.jobs.length || f.orders.length) throw Error('Need a paused, empty queue');
      t.status='submitting'; t.jobId='held';
      q.jobs.push({id:t.jobId,playerId:t.playerId,account:t.account,source:'pow',status:'queued',
        msgs:[{typeUrl:'/structs.structs.MsgStructOreMinerComplete',value:{structId:t.objectId}}],updatedAt:Date.now()});
      try {
        q.emitLocal();
        return $('.ho-orders').textContent;
      } finally {
        q.jobs.pop();t.status='idle';delete t.jobId;q.emitLocal();
      }
    })()`);
    assert.equal(paused.split('Waiting for orders to resume').length,3,'one message on the machine and another on its order');
    assert.doesNotMatch(paused,/Finishing…/);
    await view('work');
    // A linked key acts for Nova. An old key at the same index, a
    // different helper and a stranger's rig must stay out of the drawer.
    await read(`(()=>{
      const t=x.pow.active[0],q=x.txq;
      x.wallet.accounts.push({index:3,role:'key',address:'relay',label:'Beacon'});
      x.pow.settings.signers={[t.playerId]:3};
      t.account=3;
      const work={playerId:t.playerId,account:3,signer:'relay',source:'pow',status:'queued',updatedAt:1,
        msgs:[{typeUrl:'/structs.structs.MsgStructOreMinerComplete',value:{structId:t.objectId}}]};
      q.jobs.push({...work,id:'relay'},{...work,id:'replaced',signer:'expired'},
        {...work,id:'other',playerId:'1-341'},...Array.from({length:44},(_,i)=>({
          ...work,id:'history'+i,account:0,signer:f.p.address,status:'success',updatedAt:100+i
        })));
      q.emitLocal();
    })()`);
    await until("!!$('.ho-orders [data-k=cancel-relay]')");
    const linked=await named('.ho-orders');
    assert.match(linked,/via Beacon.*Lasersword/s);
    assert.equal(await read("document.querySelectorAll('.ho-orders [data-k^=cancel-]').length"),1);
    assert.match(await read("$('.ho-orders [data-k=cancel-relay]').closest('.ho-job').innerText"),/via Beacon/i);
    await tap('Close');
    await read("x.screens().live.showOrders(f.p.playerId,3)");
    await until("!!$('.ho-orders [data-k=cancel-relay]')");
    assert.equal(await read("x.wallet.activeIndex"),0,'opening a linked receipt leaves the commander in charge');
    await read(`(()=>{
      x.txq.jobs=[]; x.pow.active[0].account=0;
      delete x.pow.settings.signers;
      x.wallet.accounts.pop();
      x.txq.emitLocal();
    })()`);
    await tap('inspect-mine-demo-5-14');
    await until("!$('.hl-drawer') && !!$('[data-k=pin-5-14]')");
    assert.deepEqual(await read('x.replicants.roster.map(a => x.replicants.paused(a))'), [true, false]);
    assert.deepEqual(await read('[f.orders.length, x.txq.paused, x.replicants.doctrine.enabled]'), [0, true, false]);
    assert.deepEqual(b.problems, []);
    console.log(w + ' × ' + h + ' · officer access, helper controls, visit, return and inspect mining passed');
  } finally { await b.close(); }
}

async function play(joined) {
  const site=await serveSite();
  try {
    assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
    await run(site,320,568,true,joined);
    await run(site,1360,820,false,joined);
  } finally { await site.close(); }
}

// The normal officer and helper journeys always run against the gate's
// unmodified production assets. Only a joined session requires a test hook.
await play(false);
const outDir=mkdtempSync(join(tmpdir(),'helion-operators-'));
try {
  delete process.env.STUDIO_URL;
  process.env.STUDIO_DIST=outDir;
  await build({logLevel:'warn',build:{outDir,emptyOutDir:true},plugins:[{
    name:'helion-coverage-fixture',transform(code,id) {
      if (id.endsWith('/src/main.ts')) return code+'\nimport {newRoom} from "./chat/model";'+
        '\nwindow.installCoverage = () => ('+installCoverage+')(comms,newRoom);';
    }
  }]});
  await play(true);
} finally { rmSync(outDir,{recursive:true,force:true}); }
