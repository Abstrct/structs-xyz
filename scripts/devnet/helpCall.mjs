/* Two fresh pilots on a disposable node. Only chat is a fixture. Both
 * players enlist in the UI and keep their own generated key throughout.
 * No test endpoint can return a rig reading or award a production step. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openBrowser } from '../studio/cdp.mjs';
import { startDevnetChat } from '../studio/relayFixture.mjs';
import { joinPilot, privateWorld } from './privateWorld.mjs';

const clean=text=>assert.doesNotMatch(text,/\b\d+-\d+\b|slot \d+|structs1\w+/i);
async function capture(p,stage) {
  const folder=process.env.STUDIO_OPERATOR_SHOTS;
  if (!folder) return;
  mkdirSync(folder,{recursive:true});
  writeFileSync(join(folder,'call-'+stage+'.jpg'),await p.browser.shot('jpeg',88));
}
const text=async(p,selector='.hc-crew')=>{
  const line=await p.read('$('+JSON.stringify(selector)+')?.innerText');
  clean(line);
  return line;
};
async function accept(p,what) {
  await p.until("!!$('.confirm-back')",8000);
  assert.match(await text(p,'.confirm-back'),what);
  await p.click('.confirm-back .solid');
  await p.until("!$('.confirm-back')");
}

async function enlist(world,browser,name) {
  const ui=await joinPilot({...world,browser},name);
  const {Player:player}=await world.query('player/'+ui.pilot);
  assert.equal(player.primaryAddress,await ui.read('a.wallet.active.address'));
  assert.equal(player.name,name);
  assert.equal(player.guildId,'0-1');
  assert.ok(player.planetId);
  await ui.until("!a.txq.active.length && !!p?.planet && !!p?.fleet");
  return {...ui,browser,player};
}

// Supply only a per-device chat session, then let the normal page startup
// restore both the device vault and Comms. No wallet methods are replaced.
async function connect(p,relay) {
  const {primaryAddress:account,id,guildId,name}=p.player;
  const session={account,guildId,homeserver:relay.base,user_id:'@'+id+':crew.invalid',
    access_token:'local-'+id,device_id:'test-'+name,expires_at:null,refresh_token:null,client_id:null,token_endpoint:null};
  const storageKey=JSON.stringify('structs.comms.session.'+account);
  assert.equal(await p.read('localStorage.getItem('+storageKey+')'),null);
  await p.read('localStorage.setItem('+storageKey+','+JSON.stringify(JSON.stringify(session))+')');
  const reload=new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Session reload timed out')),18000);
    p.browser.on(event=>{
      if(event.method==='Page.loadEventFired') {clearTimeout(timer);resolve();}
    });
  });
  await Promise.all([p.browser.send('Page.reload'),reload]);
  await p.until("!!$('.voyage[data-mode=command]') && p?.playerId==='"+id+"' && !!p?.planet && a.wallet.unlocked && a.live.state==='live'");
  await p.press('Bridge menu');
  await p.press('crew');
  await p.until("!!$('[data-k=crew-join]')",12000);
  await p.press('crew-join');
  await accept(p,/Devnet Guild.*members can see you join/is);
  await p.until("!!$('[data-k=\"crew-Scout orbit\"]')");
  await p.press('Close');
}

async function build(p,world) {
  const {planetId}=p.player;
  await p.press('Bridge menu');
  await p.press('edit-world');
  await p.until("!!$('[aria-label=\"World name\"]')");
  await p.read("(()=>{const el=$('[aria-label=\"World name\"]');el.value='Beacon Cove';el.dispatchEvent(new Event('input'));})()");
  await p.press('publish-name');
  await p.committed('MsgPlanetUpdateName');
  await p.until("p.planet.Planet.name==='Beacon Cove' && !$('.hl-curtain')");
  assert.equal((await world.query('planet/'+planetId)).Planet.name,'Beacon Cove');
  await p.press('play-build');
  const pin=await p.until("$('[data-k^=\"pin-"+planetId+":\"]')?.dataset.k");
  await p.press(pin);
  await p.press('plan-14');
  await p.press('commit-build');
  await p.committed('MsgStructBuildInitiate');
  const rig=await p.until('[...p.structs.values()].find(s=>s.typeId===14 && s.built)?.id',180000);
  const {Struct:s,structAttributes}=await world.query('struct/'+rig);
  assert.ok(Number(structAttributes.status)&2);
  assert.equal(s.owner,p.pilot);
  assert.equal(s.locationId,planetId);
  assert.equal(Number(s.type),14);
  await p.press('pin-'+rig);
  // Near midnight let the node start its next production day before asking.
  await p.until("!!$('[data-k=order-step]:enabled') && p.day.deadline*1000-a.live.now()>180000",220000);
  console.log('Nova · Lasersword built on Beacon Cove, ready for its first step');
  return rig;
}

// A pre-paid idle rental on a separate station. Both pilots belong to
// the same guild, but only Vela can route this feed. Only Nova can order
// this rig here. The relay supplies no station or production readings.
async function powerHelp(world,a,b,relay,rig) {
  const {address,seed,api,query}=world;
  const vault=(await query('vault/'+b.pilot)).address;
  const balance=async()=>BigInt((await api('/cosmos/bank/v1beta1/balances/'+vault)).balances.find(c=>c.denom==='ualpha')?.amount || 0);
  const destination=a.player.substationId;
  assert.equal(destination,b.player.substationId);
  const station=async()=>(await query('substation/'+destination)).gridAttributes;
  const sourcePilot=(await query('address/'+address('tp0'))).playerId;
  await seed('tp0','structs','allocation-create',sourcePilot,'2000000','--allocation-type','dynamic');
  const supply=(await query('allocation')).Allocation.find(f=>f.sourceObjectId===sourcePilot && !f.destinationId);
  await seed('tp0','structs','substation-create',sourcePilot,supply.id);
  const source=(await query('allocation/'+supply.id)).Allocation.destinationId;
  assert.notEqual(source,destination);
  await seed('tp0','structs','provider-create',source,'2ualpha','open-market','0.1','0.1',
    '250000','1000000','10','500000','--rate-capacity','250000');
  const offer=(await query('provider')).Provider.find(p=>p.owner===sourcePilot && p.substationId===source);
  await seed('bob','bank','send',address('bob'),vault,'8000000ualpha');
  const before=await balance();
  await b.press('Bridge menu');
  await b.press('power');await b.press('power-trade');
  await b.press('form:rent:'+offer.id);
  await b.until("!!$('.offer input[aria-label=Power]')");
  await b.read("['Power','Time'].forEach(k=>{const x=$('.offer input[aria-label='+k+']');x.value='1';x.dispatchEvent(new Event('input'));})");
  await b.click('.offer .eco-form button');
  await accept(b,/Pay 0\.432 Alpha now.*Billing starts before you connect/is);
  await b.committed('MsgAgreementOpen');
  const rented=(await query('agreement')).Agreement.find(x=>x.owner===b.pilot && x.providerId===offer.id);
  assert.equal(rented.capacity,'1000000');
  const paid=await balance();
  assert.equal(before-paid,432000n);
  const seller=(await query('substation/'+source)).gridAttributes;
  assert.equal(seller.connectionCount,'0');
  assert.equal(seller.connectionCapacity,'800000','An empty station reports its first potential share');
  const feed=async()=>(await query('allocation/'+rented.allocationId)).Allocation;
  assert.equal((await feed()).destinationId,'');
  const grid=await station();
  const count=BigInt(grid.connectionCount);
  const divert=BigInt(grid.capacity)*9n/10n-BigInt(grid.load)-500000n*count;
  await seed('alice','structs','allocation-create',destination,String(divert),'--allocation-type','dynamic');
  assert.equal((await station()).connectionCapacity,'500000');
  const demand=(await query('player/'+a.pilot)).gridAttributes;
  assert.equal(BigInt(demand.capacity),0n);
  const gap=BigInt(demand.structsLoad)+BigInt(demand.load);
  assert.ok(gap>0n && gap<900000n/count);
  console.log('Nova · 500 W shared supply. The rig needs another '+Number(gap)/1000+' W.');
  await a.press('rig-support');
  await a.press('power-crew');
  await a.press('crew-Power needed');
  await accept(a,/Nova.*Power needed.*Beacon Cove.*Lasersword/is);
  await a.until("$('.hc-status[role=status]')?.innerText.includes('Sent')");
  const [call]=relay.log;
  assert.equal(call.content['xyz.structs.guild_watch'].rig,rig);
  const reply='crew-'+call.event_id+'-';
  const jobs=await b.read('a.txq.jobs.length');
  await b.press('Bridge menu');await b.press('crew');await b.press('crew-read-'+call.event_id);
  await b.press(reply+'I can help');
  await accept(b,/Vela.*Nova.*I can help.*sends no power/is);
  await b.until("$('.hc-card')?.innerText.includes('You · I can help')");
  await b.press('crew-supply');
  const route='supply-route-'+rented.allocationId;
  const preview=async()=>{
    await b.until("!!$('[data-k=supply-refresh]')",10000);
    const copy=await text(b,'.hc-power');
    assert.match(copy,/Forecast.*rental left.*Review 1 kW/is);
    assert.match(copy,/You share this station.*Nova.*With the rig drawing 500 W/is);
    assert.match(await text(b,'.hc-rig'),/No credit yet/);
    assert.equal((await feed()).destinationId,'');
    assert.equal(await b.read('a.txq.jobs.length'),jobs);
    await b.press(route);
    await b.until("!!$('.confirm-back')");
    assert.match(await text(b,'.confirm-back'),/Vela.*Nova.*same price.*still needs to start the rig/is);
  };
  await preview();
  await b.click('.confirm-back .ghost');
  if (process.env.STUDIO_OPERATOR_SHOTS) await b.until("!$('.toast')",12000);
  await capture(b,'forecast');
  await preview();
  // A different outgoing feed changes this review while consent is open.
  await seed('alice','structs','allocation-create',destination,String(10000n*count),'--allocation-type','dynamic');
  await b.click('.confirm-back .solid');
  await b.until("/Connection unconfirmed|The colony changed/.test($('.hc-power')?.innerText)",10000);
  assert.equal((await station()).connectionCapacity,'490000');
  assert.equal(await balance(),paid);
  await b.press('supply-refresh');
  await preview();
  const next=490000n+900000n/count;
  const consent=await text(b,'.confirm-back');
  assert.ok(consent.includes('490 W → '+Number(next)/1000+' W each'),consent);
  await b.click('.confirm-back .solid');
  await b.committed('MsgSubstationAllocationConnect');
  const receipt=await b.read("a.txq.jobs.find(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgSubstationAllocationConnect')))?.hash");
  const {tx}=await api('/cosmos/tx/v1beta1/txs/'+receipt);
  assert.equal(tx.body.messages.length,1);
  const [order]=tx.body.messages;
  assert.equal(order.creator,b.player.primaryAddress);
  assert.equal(order.allocationId,rented.allocationId);
  assert.equal(order.destinationId,destination);
  await b.until("$('.hc-power')?.innerText.includes('feed is connected here')",12000);
  const delivered=await text(b);
  assert.match(delivered,/Power needed.*You · I can help.*No credit yet.*1 kW feed is connected here/is);
  assert.ok(delivered.includes(Number(next)/1000+' W each'),delivered);
  assert.equal((await feed()).destinationId,destination);
  assert.equal(BigInt((await station()).connectionCapacity),next);
  assert.equal(await balance(),paid);
  assert.equal(await b.read('a.txq.jobs.length'),jobs+1);
  assert.equal(relay.log.length,2);
  await capture(b,'powered');
  console.log('Vela · cancelled once and refused a changed station. A fresh review connected 1 kW. '+Number(next)/1000+' W each, no new spending or credit.');
  assert.match(delivered,/Power ready · Nova still needs to start Lasersword.*Without this feed · .* short/is);
  assert.equal(await b.read("!!$('[data-k=supply-start]')"),false);
  const callerJobs=await a.read('a.txq.jobs.length');
  await a.press('crew-supply');
  await a.until("!!$('[data-k=supply-start]')",16000);
  const incoming=await text(a,'.hc-power');
  assert.match(incoming,/Vela connected a feed · 1 kW now.*Without this feed · .* short.*Start Lasersword · ⚡/is);
  assert.ok(incoming.includes(Number(next)/1000+' W each'),incoming);
  assert.match(await text(a,'.hc-rig'),/No credit yet/);
  assert.equal(await a.read("!!$('[data-k^=supply-route-]')"),false);
  assert.equal(await a.read('a.txq.jobs.length'),callerJobs);
  assert.equal(relay.log.length,2);
  const circuit='(()=>{const w=a.screens().live.world;return w.bay.feeds.getComponent(w.sockets.get('+JSON.stringify(rig)+'))})()';
  await a.until(circuit+'===.5');
  await capture(a,'received');
  await a.press('supply-start');
  await a.until("a.screens().live.field?.inspectedId==="+JSON.stringify(rig)+" && !$('.hl-drawer,.confirm-back')");
  await capture(a,'power-ready');
  await a.committed('MsgStructActivate');
  await a.committed('MsgStructOreMinerComplete');
  assert.equal(await a.read("a.txq.jobs.filter(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgStructActivate') && m.value.structId==="+JSON.stringify(rig)+")).length"),1);
  // The rig can report credit independently while Vela's station check
  // is still in progress. Require both readings together on this call.
  await b.press('supply-refresh');
  await b.until("$('.hc-rig')?.innerText.includes('Step credited today') && $('.hc-power')?.innerText.includes('feed is connected here')",15000);
  assert.equal((await query('production/struct/'+rig)).production.progress,1);
  assert.equal(await b.read('a.txq.jobs.length'),jobs+1);
  assert.equal((await feed()).destinationId,destination);
  assert.match(await text(b),/Lasersword · 1\/3 · Step credited today.*1 kW feed is connected here/is);
  assert.doesNotMatch(await text(b,'.hc-power'),/Power ready|Without this feed|Review 1 kW/);
  await capture(b,'powered-credit');
  await a.press('rig-call');
  await a.until("$('.hc-rig')?.innerText.includes('Step credited today')");
  await a.press('crew-supply');
  await a.until("$('.hc-power')?.innerText.includes('Vela connected')",16000);
  assert.match(await text(a,'.hc-rig'),/Step credited today/);
  assert.doesNotMatch(await text(a,'.hc-power'),/Power ready|Without this feed/);
  assert.equal(await a.read("!!$('[data-k=supply-start]')"),false);
  await a.press(reply+'Thanks, crew · Call closed');
  await accept(a,/Nova.*Close your call.*Thanks, crew/is);
  await b.until("$('.hc-card')?.innerText.includes('Closed with thanks')");
  assert.equal(await b.read("!!$('.hc-power')"),false);
  assert.equal(relay.log.length,3);
  assert.equal(relay.log[2].content['m.relates_to']['m.in_reply_to'].event_id,call.event_id);
  assert.deepEqual(relay.requests,[]);
  assert.deepEqual(relay.failures,[]);
  for (const p of [a,b]) assert.deepEqual(p.browser.problems,[]);
  console.log('Nova started the rig and earned one step. Vela observed credit in the same call. Nova closed it.');
}

async function exercise(world,a,b,relay) {
  await connect(a,relay);
  await connect(b,relay);
  assert.deepEqual(relay.joins,[a,b].map(p=>'@'+p.pilot+':crew.invalid'));
  assert.deepEqual(relay.log,[]);
  const rig=await build(a,world);
  if (process.argv.includes('--power')) return powerHelp(world,a,b,relay,rig);
  const planet=a.player.planetId;
  const observed=[];
  b.browser.on(event=>{
    if (event.method!=='Network.requestWillBeSent') return;
    const {url,method}=event.params.request;
    if (url.startsWith(world.lcd+'/')) observed.push(method+' '+new URL(url).pathname);
  });
  const reading=()=>world.query('production/struct/'+rig);
  const before=await reading();
  const {day,deadline}=before.window;
  assert.equal(before.production.progress,0);
  assert.equal(before.production.solvedToday,false);
  const orders=await b.read('a.txq.jobs.length');
  await a.press('rig-support');
  await a.press('power-crew');
  await a.press('crew-Scout orbit');
  await accept(a,/Nova.*Scout orbit.*Beacon Cove.*Lasersword/is);
  await a.until("$('.hc-status[role=status]')?.innerText.includes('Sent')");
  assert.equal(relay.log.length,1);
  const [call]=relay.log;
  assert.equal(call.sender,'@'+a.pilot+':crew.invalid');
  assert.match(call.content.body,/Scout orbit · Lasersword on Beacon Cove/);
  const meta=call.content['xyz.structs.guild_watch'];
  assert.equal(meta.guild,a.player.guildId);
  assert.equal(meta.rig,rig);
  assert.equal(meta.world,planet);
  assert.equal(meta.day,day);
  assert.ok(meta.until<=Number(deadline)*1000 && meta.until>Date.now());
  const reply='crew-'+call.event_id+'-';
  await b.press('tab-guild');
  await b.until("$('[data-k=\"pin-"+planet+"\"]')?.title.includes('Scout')",20000);
  await b.press('pin-'+planet);
  await b.press('open-request');
  const check=async pattern=>{
    await b.press('crew-rig-check');
    await b.until("!!$('[data-k=crew-rig-check]') && $('.hc-rig')?.innerText.includes('Check again')",16000);
    assert.match(await text(b,'.hc-rig'),pattern);
  };
  await check(/Lasersword.*0\/3.*No credit yet/is);
  assert.doesNotMatch(await text(b),/From Nova · Home of Nova/i);
  await capture(b,'first-reading');
  await b.press(reply+'I can help');
  await accept(b,/Vela.*Nova.*I can help/is);
  await a.until("$('.hc-card')?.innerText.includes('Vela · I can help')");
  assert.equal(relay.log.length,2);
  const offer=relay.log[1];
  assert.equal(offer.sender,'@'+b.pilot+':crew.invalid');
  assert.equal(offer.content['m.relates_to']['m.in_reply_to'].event_id,call.event_id);
  // Only the disposable node can tell either commander what is in orbit.
  const scan=async(p,label)=>{
    const route='/structs/planet/'+planet;
    const start=observed.length;
    await p.press('crew-scan');
    await p.until("$('.hc-scout')?.innerText.includes('Your scan')",16000);
    const {Planet:w}=await world.query('planet/'+planet);
    assert.equal(w.owner,a.pilot);
    assert.equal(w.locationListCount,'0');
    assert.match(await text(p,'.hc-scout'),label);
    assert.doesNotMatch(await text(p),/Sent to the guild lobby/,'Checking orbit stays private');
    if (p===b) assert.ok(observed.slice(start).filter(r=>r.endsWith(route)).length>=2);
  };
  await scan(b,/Your scan · 0 visiting fleets/);
  assert.equal(relay.log.length,2,'A private observation cannot reach the lobby');
  await b.press('crew-share-scan');
  await accept(b,/Vela.*Nova.*Orbit scan · 0 visiting fleets/is);
  await a.until("$('.hc-scout')?.innerText.includes('Vela reported')");
  assert.equal(relay.log.length,3);
  const report=relay.log[2].content;
  assert.equal(report['m.relates_to']['m.in_reply_to'].event_id,call.event_id);
  assert.equal(report['xyz.structs.guild_watch'],undefined);
  assert.doesNotMatch(report.body,/Beacon Cove|Lasersword/);
  assert.match(await text(a),/1 volunteer.*Vela reported · 0 visiting fleets.*No credit yet/is);
  assert.equal(await a.read("!!$('[data-k=crew-share-scan]')"),false);
  await scan(a,/Vela reported · 0 visiting fleets.*Your scan · 0 visiting fleets/is);
  await capture(a,'orbit');
  console.log('Scout orbit · Vela shared a private-node count and Nova independently rechecked. No credit from either scan.');
  assert.equal(relay.log.length,3);
  assert.equal((await reading()).production.solvedToday,false);
  assert.equal(await b.read('a.txq.jobs.length'),orders);
  await b.press(reply+'watch');
  await b.until("location.pathname==='/live/"+a.pilot+"' && !!$('.voyage[data-mode=watch]') && a.empire.players.get('"+a.pilot+"')?.structs.has('"+rig+"')");
  assert.equal(await b.read("a.empire.players.get('"+a.pilot+"').account"),-1);
  assert.equal(await b.read('a.wallet.active.address'),b.player.primaryAddress);
  // The original request places the observer at the correct machine.
  // No layer selection, manual targeting or additional orders are needed.
  const inspection=async()=>{
    assert.equal(await b.read("!!$('.hl-pin[data-state=open], .hf-hud [data-k^=order-], .hf-hud [data-k^=commit-], .hf-plans, [data-k=rig-support], [data-k=field-raid]')"),
      false,'A guest inspects the colony without build pads or owner controls');
    assert.equal(await b.read("document.querySelectorAll('.hf-layers button').length"),4);
    assert.ok(await b.read("$('[data-k=\"Return to call\"]')?.offsetWidth"));
  };
  await b.until("a.screens().live.field?.inspectedId==='"+rig+"'");
  await b.until("/Lasersword.*0\\/3.*Idle/is.test($('.hf-info')?.innerText)",12000);
  await inspection();
  await capture(b,'watch');
  const layer=await b.read("$('.hf-layers [aria-pressed=true]').dataset.k");
  await b.press(layer==='layer-air'?'layer-water':'layer-air');
  await b.until("/No units visible/i.test($('.hf-info')?.innerText)");
  await inspection();
  const flagship=await a.read('p.fleet.commandStruct');
  assert.ok(flagship);
  await b.press('tab-fleet');
  await b.until("/Fleet watch/i.test($('.hf-info')?.innerText)",10000);
  await inspection();
  await b.press('pin-'+flagship);
  await b.until("/HP/i.test($('.hf-info')?.innerText)",10000);
  await inspection();
  await capture(b,'fleet');
  const flight=await b.read("$('.hf-layers [aria-pressed=true]').dataset.k");
  await b.press(flight==='layer-air'?'layer-water':'layer-air');
  await b.until("/No units visible/i.test($('.hf-info')?.innerText)");
  assert.equal(await b.read("!!$('[data-k=pin-"+flagship+"]')"),false,'A visitor sees the flagship only on its occupied layer');
  await inspection();
  await b.press('tab-home');
  await b.until("/Colony watch/i.test($('.hf-info')?.innerText)",10000);
  assert.equal(await b.read("$('.hf-layers [aria-pressed=true]').dataset.k"),layer);
  await b.press('pin-'+rig);
  await b.until("/Lasersword/i.test($('.hf-info')?.innerText)",10000);
  console.log('Vela · chart, original request, volunteer and visit. No credit from the offer.');

  await world.guard();
  const ownerReceipt=async type=>{
    const height=await a.committed(type);
    const url='/structs.structs.'+type;
    const jobs=await a.read("a.txq.jobs.filter(j=>j.status==='success' && j.msgs.some(m=>m.typeUrl==='"+url+"')).map(j=>j.hash)");
    assert.equal(jobs.length,1);
    const {tx}=await world.api('/cosmos/tx/v1beta1/txs/'+jobs[0]);
    const [msg]=tx.body.messages.filter(m=>m['@type']===url);
    assert.equal(msg.creator,a.player.primaryAddress);
    assert.equal(msg.structId,rig);
    return height;
  };
  await a.press('crew-/live/'+a.pilot+'/'+rig);
  await a.until("!!$('[data-k=order-step]:enabled') && !$('.hl-drawer')");
  await a.press('order-step');
  const started=await ownerReceipt('MsgStructActivate');
  await a.until("p.steps.get('"+rig+"')?.progress===1",180000);
  const solved=await ownerReceipt('MsgStructOreMinerComplete');
  assert.ok(solved>started);
  const {window,production:s}=await reading();
  const {mine}=await world.query('production/player/'+a.pilot);
  assert.equal(window.day,day);
  for(const record of [s,mine]) {
    assert.equal(record.playerId,a.pilot);
    assert.equal(record.planetId,planet);
    assert.equal(record.structId,rig);
    assert.equal(record.progress,1);
    assert.equal(record.solvedToday,true);
    assert.equal(record.solvedDay,day);
  }
  assert.equal(relay.log.length,3);
  console.log('Node · activated at block '+started+', one mining step at '+solved+' on the original rig');
  // Mining 1/3 can still be in flight on the spectator’s last reading.
  // Require the actual credit on this rig before checking the next shift.
  await b.until("$('.hf-info')?.innerText.includes('1/3 done')",35000);
  assert.match(await text(b,'.hf-info'),/Lasersword.*1\/3 done · Next shift in/is);
  await inspection();
  await capture(b,'watch-credit');
  await b.press('Return to call');
  await b.until("$('.hc-card')?.innerText.includes('You · I can help')");
  assert.match(await text(b),/Scout orbit.*Beacon Cove/is);
  const cutoff=observed.length;
  await check(/Lasersword.*1\/3.*Step credited today/is);
  const requests=observed.slice(cutoff);
  for(const path of ['player/'+a.pilot,'production/struct/'+rig,'production/player/'+a.pilot])
    assert.ok(requests.includes('GET /structs/'+path),'The observer must request '+path+' directly after returning');
  assert.ok(observed.every(route=>/^(GET|OPTIONS) /.test(route)),'A visit cannot send an order');
  await capture(b,'credited');
  assert.equal(await b.read('a.txq.jobs.length'),orders);
  await a.press('Bridge menu');
  await a.press('crew');
  await a.press('crew-read-'+call.event_id);
  assert.match(await text(a,'.hc-rig'),/Lasersword.*1\/3.*Step credited today/is);
  await a.press(reply+'Thanks, crew · Call closed');
  await accept(a,/Nova.*Close your call.*Thanks, crew/is);
  for (const p of [a,b]) {
    await p.until("$('.hc-card')?.innerText.includes('Closed with thanks')");
    assert.equal(await p.read('a.wallet.active.address'),p.player.primaryAddress);
    assert.equal(await p.read('location.pathname'),'/live');
    assert.deepEqual(p.browser.problems,[]);
  }
  assert.equal(relay.log.length,4);
  assert.equal(relay.log[3].content['m.relates_to']['m.in_reply_to'].event_id,call.event_id);
  for(const {content} of relay.log) {clean(content.body);clean(content.formatted_body || '');}
  assert.deepEqual(relay.requests,[],'The local lobby cannot provide colony data');
  assert.deepEqual(relay.failures,[]);
  console.log('Both pilots confirmed the same first step and acknowledged the original call.');
}

await privateWorld(async world=>{
  const second=await openBrowser({w:360,h:740,mobile:true},{siteBase:world.base,
    flags:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  let relay;
  try {
    await second.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    const a=await enlist(world,world.browser,'Nova');
    const b=await enlist(world,second,'Vela');
    assert.notEqual(a.player.primaryAddress,b.player.primaryAddress);
    await world.guard();
    relay=await startDevnetChat(new URL(world.base).origin,[a.player,b.player]);
    await exercise(world,a,b,relay);
  } finally {
    await relay?.close();
    await second.close();
  }
},{blockTime:process.argv.includes('--power')?'300ms':'125ms'});
