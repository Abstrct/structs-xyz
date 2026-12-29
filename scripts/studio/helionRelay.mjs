/** Two pilots in isolated touch browsers, one production build, real Matrix
 * serialization/transport/reducer and read-only colony queries. Only the
 * local session, homeserver, block clock and LCD responses are simulated. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {startRelay,pilots,localOnly,connect} from './relayFixture.mjs';

const shots=process.env.STUDIO_OPERATOR_SHOTS;
const power=process.argv.includes('--power');
const escort=process.argv.includes('--escort');
if (shots) mkdirSync(shots,{recursive:true});

async function phone(site,relay,i,profiles) {
  const pilot=pilots[i];
  const b=await openBrowser({w:i?390:360,h:i?844:740,mobile:true,dpr:1},{
    siteBase:site.base,init:'('+localOnly+')('+JSON.stringify(relay.base)+','+power+');',
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  profiles.push(b);
  const read=expr=>b.evaluate(`(()=>{const $=s=>document.querySelector(s),x=window.__structs;return (${expr});})()`);
  const wait=async expr=>{
    for (const end=Date.now()+30000;Date.now()<end;await sleep(90)) {
      assert.deepEqual(b.problems,[]);
      assert.deepEqual(relay.failures,[]);
      const result=await read(expr);
      if (result) return result;
    }
    throw Error(pilot.name+' waiting for '+expr+'\n'+await read('document.body.innerText.slice(-1200)'));
  };
  const press=async selector=>{
    const pt=await wait(`(async()=>{
      const el=$(${JSON.stringify(selector)});
      if(!el || el.disabled)return;
      el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
      await new Promise(requestAnimationFrame);
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return el.isConnected && el.contains(document.elementFromPoint(x,y)) && {x,y};
    })()`);
    await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]});
    await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  };
  const tap=key=>press('[data-k="'+key+'"]');
  const text=async(selector='.hc-crew')=>{
    const copy=await read('$('+JSON.stringify(selector)+').innerText');
    assert.doesNotMatch(copy,/\b\d+-\d+\b|slot \d+|!lobby|crew\.invalid|fixture-/i);
    return copy;
  };
  const draft=async expectation=>{
    await wait("!!$('.confirm-back .solid')");
    assert.match(await text('.confirm-back'),expectation);
  };
  // The fixture rejects every key and enqueue request independently.
  // Vela may review a feed only while her order queue is available.
  let paused=true;
  const pause=async value=>{paused=value;await read('x.txq.paused='+value);};
  const check=async (name,preview=false)=>{
    assert.deepEqual(await read('[x.wallet.active.playerId,x.empire.commander.playerId,x.txq.jobs.length,x.txq.paused,window.blockedWrites]'),
      [pilot.id,pilot.id,0,paused,[]]);
    assert.deepEqual(await read("Object.keys(localStorage).filter(k=>k.startsWith('structs.comms.session.'))"),
      ['structs.comms.session.'+pilot.primaryAddress]);
    if (preview==='visit') {
      assert.ok(await read("!!$('.voyage[data-mode=watch] .hf-hud') && !!$('[data-k=\"Return to call\"]')"));
      assert.equal(await read("!!$('.confirm-back,.hl-drawer,.hf-hud [data-k^=commit-]')"),false);
      await text('.hf-hud');
    } else if (preview==='stock') {
      assert.ok(await read("location.pathname.endsWith('/live') && !!$('.trade-station .fd-cards')"));
      assert.equal(await read("!!$('.confirm-back,.fd-detail,[data-k^=commit-]')"),false);
      assert.ok(await read("$('.hl-drawer').scrollWidth<=$('.hl-drawer').clientWidth+1"));
      await text('.trade-station');
    } else if (preview) {
      assert.ok(await read("location.pathname.endsWith('/live') && !!$('.voyage[data-mode=command] .hf-hud')"));
      assert.equal(await read("!!$('.confirm-back,.hl-drawer,.hf-hud [data-k^=commit-]')"),false);
      await text('.hf-hud');
    } else {
      assert.ok(await read("location.pathname.endsWith('/live') && !!$('.voyage[data-mode=command] .hc-crew')"));
      assert.ok(await read("$('.hl-drawer').scrollWidth<=$('.hl-drawer').clientWidth+1"));
      await text();
    }
    if (shots) writeFileSync(shots+'/relay-'+pilot.name+'-'+name+'.jpg',await b.shot('jpeg',90));
  };
  await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*','ws://*']});
  await b.send('Page.navigate',{url:site.base+'/command'});
  await wait("!$('#boot') && !!$('.lf-guest')");
  await b.evaluate(`(${connect})(${JSON.stringify(relay.base)},${JSON.stringify(pilot)})`);
  await wait("!!$('.voyage[data-mode=command]') && x.empire.commander?.name==="+JSON.stringify(pilot.name));
  const escape=async()=>{
    for (const type of ['keyDown','keyUp']) await b.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape'});
  };
  return {read,wait,tap,draft,text,check,press,escape,pause};
}

// A second Vela session changes the offer during review. Neither the
// feed nor the price changes. Nova sees the change at the blocked rig.
async function otherDevice(site,relay,profiles,a,b,key,id) {
  const second=await phone(site,relay,1,profiles);
  await second.tap('Bridge menu');
  await second.tap('crew');
  await second.tap(key);
  await second.wait("$('.hc-card')?.innerText.includes('You · I can help')");
  await a.tap('crew-/live/1-340/5-15');
  await a.wait("$('[data-k=rig-call]')?.innerText.includes('Vela offered') && !$('.hl-drawer')");
  await b.tap('supply-route-6-8');
  await b.draft(/Vela.*Sundown/is);
  await second.tap('crew-'+id+'-Standing down');
  await second.draft(/Standing down/);
  await second.press('.confirm-back .solid');
  await b.wait("$('.hc-card')?.innerText.includes('You · Standing down')");
  await a.wait("$('[data-k=rig-call]')?.innerText.includes('Offer ended')");
  await a.check('offer-ended',true);
  await b.press('.confirm-back .solid');
  await b.wait("$('.hc-power')?.innerText.includes('No order sent')");
  await b.check('changed-offer');
  await second.tap('crew-'+id+'-I can help');
  await second.draft(/sends no power/);
  await second.press('.confirm-back .solid');
  await b.wait("$('.hc-card')?.innerText.includes('You · I can help')");
  await a.wait("$('[data-k=rig-call]')?.innerText.includes('Vela offered')");
  await a.tap('rig-call');
  await a.wait("$('.hc-card')?.innerText.includes('Vela · I can help')");
  await b.tap('supply-refresh');
  await b.wait("!!$('[data-k=supply-route-6-8]')");
  await second.check('offered-again');
  assert.deepEqual(profiles.at(-1).problems,[]);
  await profiles.pop().close();
}

/** Continue from Nova's selected refinery and Vela's open scout thread.
 * The recommendation is a reply. It never fills a call or moves a hull. */
async function escortDesign(a,b,relay) {
  const before=relay.log.length;
  const formation=()=>a.read(`(()=>{
    const p=x.empire.commander;
    return [p.fleet.land,[...p.structs.keys()].sort(),p.structs.get('5-15').defenders];
  })()`);
  const original=await formation();
  await b.tap('crew-back');
  await a.tap('rig-support');
  await a.tap('power-crew');
  await a.tap('crew-Escort design');
  await a.draft(/Nova.*Horizon.*Escort design.*Helion.*Greybox/is);
  await a.press('.confirm-back .solid');
  await a.wait("!!$('[data-k=crew-back]') && $('.hc-card')?.innerText.includes('Your call')");
  assert.equal(relay.log.length,before+1);
  const request=relay.log[before];
  assert.equal(request.sender,'@1-340:crew.invalid');
  const watch=request.content['xyz.structs.guild_watch'];
  assert.deepEqual([watch.need,watch.world,watch.rig,watch.day],['Escort design','2-80','5-15',relay.day]);
  await b.tap('crew-read-'+request.event_id);
  await b.wait("!!$('[data-k=crew-escort-read]')");
  assert.match(await b.text(),/Escort design.*From Nova/is);
  const choose=async()=>{
    await b.tap('crew-escort-read');
    await b.tap('crew-escort-8');
    await b.wait("!!$('[data-k=crew-escort-send]')");
    assert.match(await b.text('.hc-escort'),/Archer/i);
    assert.match(await b.text('.hc-escort'),/Land/i);
  };
  const review=async()=>{
    await b.tap('crew-escort-send');
    await b.draft(/Vela.*Nova.*Escort idea · Archer on Land.*choice stays with the owner/is);
    assert.equal(relay.log.length,before+1,'A preview cannot publish a design');
  };
  await choose();
  await b.check('escort-design');
  await review();
  await b.press('.confirm-back .ghost');
  await b.wait("!$('.confirm-back')");
  assert.equal(relay.log.length,before+1,'A cancelled idea stays private');
  await review();
  const reads=relay.requests.length;
  relay.greyboxPad(false);
  try {
    await b.press('.confirm-back .solid');
    await b.wait("$('.hc-escort')?.innerText.includes('Nothing sent')");
    assert.ok(relay.requests.slice(reads).includes('/structs/planet/2-80'),'Recheck the actual occupied pad');
    assert.equal(await b.read("!!$('[data-k=crew-escort-send]:enabled')"),false);
    assert.equal(relay.log.length,before+1,'A missing rig must invalidate the recommendation');
    await b.check('escort-changed');
  } finally { relay.greyboxPad(true); }
  await a.read('x.empire.refresh("1-340")');
  await choose();
  await review();
  await b.press('.confirm-back .solid');
  await a.wait("/Vela suggests Archer/i.test($('.hc-escort')?.innerText)");
  assert.equal(relay.log.length,before+2);
  const {sender,content}=relay.log[before+1];
  assert.equal(sender,'@1-510:crew.invalid');
  assert.equal(content.msgtype,'m.text');
  assert.equal(content['m.relates_to']['m.in_reply_to'].event_id,request.event_id);
  assert.deepEqual(content['m.mentions'].user_ids,[request.sender]);
  assert.equal(content['xyz.structs.guild_watch'],undefined);
  // Matrix prefixes an ordinary reply with a quoted fallback.
  assert.equal(content.body.split('\n\n').at(-1),'Guild Watch · Escort idea · Archer on Land');
  assert.doesNotMatch(JSON.stringify(content),/Helion|Greybox|2-80|5-15/);
  for (const {content:message} of relay.log.slice(before))
    for (const field of ['body','formatted_body']) assert.doesNotMatch(message[field] || '',/\b\d+-\d+\b|slot \d+|\bday \d+/i);
  assert.match(await a.text(),/No volunteer yet/i);
  assert.doesNotMatch(await a.text(),/I can help|Vela volunteered|Archer (?:assigned|delivered|built)/i);
  await a.check('escort-idea');
  await a.tap('crew-escort-preview');
  await a.wait("!!$('[data-k=pin-escort-idea]') && !!$('[data-k=cover-find]')");
  const hud=await a.text('.hf-hud');
  for (const name of [/Archer/i,/Greybox/i,/Idea|Preview/i]) assert.match(hud,name);
  await a.check('escort-preview',true);
  await b.check('escort-sent');
  // Go from a recommendation to a matching build, then compare stock.
  // No suggestion may select, reserve or silently substitute a design.
  await a.tap('cover-drill');
  await a.wait("!!$('[data-k=pin-drill-10]')");
  assert.match(await a.text('.hf-info'),/Drill.*Archer vs Rolling Thunder.*Can intercept.*No counterfire/is);
  await a.check('escort-drill',true);
  assert.ok(await a.read(`[...document.querySelectorAll('.hf-key[data-k^=drill-]')].every(el=>{
    const caption=el.lastElementChild, range=document.createRange();
    range.selectNodeContents(caption);
    return el.clientHeight>=42 && range.getClientRects().length===1 && el.scrollWidth<=el.clientWidth+1;
  })`),'All four layers fit on the smallest phone');
  await a.tap('pin-drill-10');
  await a.wait("$('.hf-info')?.textContent.includes('fire back')");
  await a.check('escort-return-fire',true);
  await a.tap('drill-water');
  await a.wait("$('.hf-info')?.textContent.includes('Longshot vs Hydra')");
  assert.match(await a.text('.hf-info'),/No counterfire/i);
  await a.tap('field-back');
  await a.wait("!!$('[data-k=pin-escort-idea]')");
  assert.match(await a.text('.hf-info'),/Archer/i);
  await a.tap('cover-find');
  await a.wait("$('.hf-info')?.textContent.includes('Crew pick · Archer')");
  await a.tap('cover-build');
  await a.wait("$('[data-k=pin-escort-8]')?.textContent.includes('Crew pick')");
  assert.doesNotMatch(await a.text('[data-k=pin-escort-9]'),/Crew pick/);
  await a.check('escort-plans',true);
  await a.tap('field-back');
  relay.stock(true);
  await a.tap('cover-yard');
  await a.wait("$('.trade-station .fd-card')?.textContent.includes('Crew pick')");
  await a.check('escort-stock','stock');
  assert.ok(await a.read(`(()=>{const card=$('.trade-station .fd-card');
    return card.lastElementChild.getBoundingClientRect().left>=card.querySelector('.fd-art').getBoundingClientRect().right;
  })()`),'Power costs line up with the recommended design');
  await a.tap('depot:reassess');
  await a.wait("!$('.hl-curtain') && !!$('[data-k=cover-yard]')");
  relay.stock(false);
  await a.tap('cover-yard');
  await a.wait("$('.trade-station')?.textContent.includes('Archer unavailable')");
  assert.match(await a.text('.fd-cards'),/Breakaway/i);
  assert.doesNotMatch(await a.text('.fd-cards'),/Crew pick|Archer/i);
  await a.check('escort-stock-changed','stock');
  await a.tap('depot:reassess');
  await a.wait("!$('.hl-curtain') && !!$('[data-k=cover-yard]')");
  await a.tap('field-back');
  await a.wait("/Greybox/i.test($('.hf-info')?.innerText) && !!$('[data-k=rig-support]') && !$('[data-k=pin-escort-idea]')");
  assert.deepEqual(await a.read('[x.txq.jobs.length,x.wallet.active.playerId,window.blockedWrites]'),[0,pilots[0].id,[]]);
  assert.deepEqual(await formation(),original,'Previewing a design cannot build or assign a guard');
  assert.equal(relay.log.length,before+2,'Previewing cannot post a follow-up');
  console.log('Escort design · cancelled and stale proposals stayed private, one named reply reached a read-only preview');
}

async function roundTrip(site,relay,profiles) {
  const a=await phone(site,relay,0,profiles);
  const b=await phone(site,relay,1,profiles);
  const holdSend=async()=>{
    relay.delayNext();
    await a.press('.confirm-back .solid');
    for (const end=Date.now()+15000;!relay.pending() && Date.now()<end;await sleep(60)) {}
    assert.ok(relay.pending(),'Expected a pending lobby send');
    assert.match(await a.text('.hc-sending'),/Sending to the guild/);
    assert.equal(await a.read("!!$('[data-k=crew-back]')"),false,'A local echo is not a received call');
  };
  await b.tap('Bridge menu');
  await b.tap('crew');
  await b.tap('crew-Coverage');
  await b.wait("!!$('.hc-summary')");
  assert.match(await b.text(),/0 calls unfilled/);
  await a.tap('Reports');
  await a.tap('5-15');
  await a.tap('/support');
  await a.tap('power-crew');
  await a.wait("$('.hc-card')?.innerText.includes('Greybox')");
  await a.wait("!!$('[data-k=crew-join]')");
  await a.check('entry');
  await a.tap('crew-join');
  await a.draft(/Nova.*Horizon.*members can see you join/s);
  await a.press('.confirm-back .ghost');
  assert.deepEqual(relay.joins,[],'Viewing the lobby must not join it');
  await a.tap('crew-join');
  await a.draft(/Nova.*Horizon/s);
  await a.press('.confirm-back .solid');
  await a.wait("!!$('[data-k=\"crew-Power needed\"]')");
  assert.deepEqual(relay.joins,['@1-340:crew.invalid']);
  assert.equal(relay.log.length,0,'Joining a lobby must not publish a call');
  assert.match(await a.text(),/5\/6/);
  await a.tap('crew-Power needed');
  await a.draft(/Nova.*Power needed.*Helion.*Greybox/s);
  await a.press('.confirm-back .ghost');
  assert.equal(relay.log.length,0,'A cancelled draft cannot reach the second phone');
  await a.tap('crew-Power needed');
  await a.draft(/Nova.*Power needed/);
  await holdSend();
  assert.match(await b.text(),/0 calls unfilled/);
  relay.release();
  await b.wait("$('.hc-world')?.innerText.includes('Nova')");
  assert.equal(relay.log.length,1);
  const [request]=relay.log;
  assert.equal(request.sender,'@1-340:crew.invalid');
  assert.match(request.content.body,/^Guild Watch · Power needed · Greybox on Helion · until \d\d:\d\d:\d\d UTC$/);
  const watch=request.content['xyz.structs.guild_watch'];
  assert.deepEqual(watch,{v:1,guild:'0-53',world:'2-80',rig:'5-15',day:relay.day,need:'Power needed',
    subject:'Greybox on Helion',until:watch.until});
  assert.ok(Number.isSafeInteger(watch.until) && watch.until>request.origin_server_ts);
  assert.equal(request.content['m.relates_to'],undefined);
  assert.match(await b.text(),/1 call unfilled.*(?:Helion|Nova’s world).*Power needed.*Nova asks.*Unfilled/s);
  await b.check('request');
  const key='crew-read-'+request.event_id;
  await a.wait("$('.hc-rig') && $('.hc-status[role=status]')?.innerText.includes('Sent')");
  await b.tap(key);
  await b.tap('Back');
  assert.equal(await b.read('document.activeElement.dataset.k'),key);
  await b.tap('Close');
  await b.tap('Bridge menu');
  await b.tap('crew');
  await b.wait("$('.hc-card')?.innerText.includes('Power needed')");
  assert.match(await b.text(),/Your crew needs help.*Power needed.*Call for help/is);
  await b.tap('Close');
  await b.tap('tab-guild');
  await b.wait(`$('[data-k="pin-2-80"]')?.title.includes('Power')`);
  await b.tap('pin-2-80');
  await b.tap('open-request');
  assert.match(await a.text(),/No volunteer yet.*Raid holds/s);
  await b.tap('crew-rig-check');
  await b.wait("$('.hc-rig')?.innerText.includes('Raid holds')");
  assert.match(await b.text(),/Greybox.*5\/6/s);
  await b.tap('crew-'+request.event_id+'-I can help');
  await b.draft(/Vela.*Nova.*(?:Helion|Nova’s world).*I can help.*sends no power/s);
  assert.equal(relay.log.length,1,'An unapproved offer cannot fill a request');
  await b.press('.confirm-back .solid');
  await a.wait("$('.hc-card')?.innerText.includes('Vela · I can help')");
  await b.wait("$('.hc-card')?.innerText.includes('You · I can help')");
  assert.equal(relay.log.length,2);
  const offer=relay.log[1];
  assert.equal(offer.sender,'@1-510:crew.invalid');
  assert.equal(offer.content['m.relates_to']['m.in_reply_to'].event_id,request.event_id);
  assert.deepEqual(offer.content['m.mentions'].user_ids,[request.sender]);
  assert.match(offer.content.body,/Nova .*Power needed.*Greybox on Helion.*I can help/s);
  assert.match(await a.text(),/1 volunteer.*Vela · I can help.*Raid holds/s);
  assert.match(await b.text(),/1 volunteer.*Raid holds/s);
  for (const p of [a,b]) {
    assert.deepEqual(await p.read("[document.querySelectorAll('.hc-lamps i').length,document.querySelectorAll('.hc-lamps [data-lit]').length]"),[6,5]);
    assert.equal(await p.read("!!$('.hc-credit')"),false,'A reply cannot light a credit');
  }
  await a.check('volunteer');
  // The player can visit the blocked machine before it earns credit,
  // then come back to the same volunteer without looking for a chart pin.
  await a.tap('crew-/live/1-340/5-15');
  await a.wait("$('[data-k=rig-call]')?.innerText.includes('Vela offered') && !$('.hl-drawer')");
  await a.check('held-rig',true);
  await a.tap('rig-call');
  await a.wait("$('.hc-card')?.innerText.includes('Vela · I can help')");
  assert.equal(relay.log.length,2);
  let replies=2;
  if (power) {
    await b.pause(false);
    await b.tap('crew-supply');
    await b.wait("!!$('[data-k=supply-refresh]')");
    assert.match(await b.text('.hc-power'),/Sundown.*2 connected · 600 W each.*200 W short.*600 W → 1\.05 kW each · 250 W spare for Nova.*If another pilot connects · 700 W each · 100 W short for Nova/is);
    await b.check('forecast');
    await b.tap('supply-route-6-8');
    await b.draft(/Vela.*Sundown.*Nova.*If another pilot connects · 700 W each · 100 W short for Nova.*can’t use this feed elsewhere/is);
    await b.press('.confirm-back .ghost');
    await b.check('cancelled');
    await otherDevice(site,relay,profiles,a,b,key,request.event_id);
    replies+=2;
    assert.equal(relay.log.length,replies,'Exactly one withdrawal and one fresh offer');
    await b.tap('supply-route-6-8');
    await b.draft(/Vela.*Sundown/is);
    relay.joinStation();
    await b.press('.confirm-back .solid');
    await b.wait("$('.hc-power')?.innerText.includes('Connection unconfirmed')");
    await b.tap('supply-refresh');
    await b.wait("$('.hc-power')?.innerText.includes('3 connected')");
    assert.match(await b.text('.hc-power'),/400 W → 700 W each · 100 W short for Nova.*525 W each · 275 W short for Nova/is);
    await b.check('station-changed');
    await b.tap('supply-route-6-8');
    await b.draft(/Vela.*Sundown.*100 W short for Nova/is);
    relay.divert();
    await b.press('.confirm-back .solid');
    await b.wait("$('.hc-power')?.innerText.includes('Connection unconfirmed')");
    await b.tap('supply-refresh');
    await b.wait("$('.hc-power')?.innerText.includes('no idle feed')");
    assert.equal(await b.read("!!$('[data-k=supply-route-6-8]')"),false);
    await b.pause(true);
    assert.equal(relay.log.length,replies,'Routing cannot post to the lobby');
    await b.check('rerouted');
    // A volunteer in the lobby is not a delivery. The first connection
    // reading is requested by the owner, never by simply opening a call.
    const receipts=()=>relay.requests.filter(path=>path==='/cosmos/tx/v1beta1/txs').length;
    assert.equal(receipts(),0);
    await a.tap('crew-supply');
    await a.wait("$('.hc-power')?.innerText.includes('No recent crew feed verified')");
    assert.doesNotMatch(await a.text('.hc-power'),/Vela/);
    assert.equal(receipts(),1);
    const gridUpdate=(p,attributeId,value)=>p.read(`(()=>{
      const tx={height:1001,time:Date.now(),hash:'D'.repeat(64),
        events:[{type:'EventGrid',data:{attributeId:'${attributeId}',value:'${value}'}}]};
      for (const receive of x.live.txL) receive(tx);
    })()`);
    await gridUpdate(a,'6-4-7','1000000');
    assert.ok((await a.text('.hc-power')).includes('No recent crew feed verified'));
    relay.connectCrewFeed();
    await gridUpdate(a,'6-4-5','1050000');
    await a.wait("$('.hc-power')?.innerText.includes('Vela connected')");
    assert.equal(receipts(),2);
    const receipt=await a.text('.hc-power');
    assert.match(receipt,/2 connected · 1\.05 kW each.*Vela connected a feed · 1 kW now.*Without this feed · 200 W short.*250 W spare.*The raid still blocks.*700 W each · 100 W short/is);
    assert.doesNotMatch(receipt,/Power ready|Review|credit/i);
    assert.equal(await a.read("!!$('[data-k=supply-start]')"),false);
    assert.equal(await a.read("!!$('[data-k^=supply-route-]')"),false);
    await a.check('received');
    await b.tap('supply-refresh');
    await b.wait("$('.hc-power')?.innerText.includes('feed is connected here')");
    assert.match(await b.text('.hc-power'),/250 W spare.*The raid still blocks.*feed is connected here.*Without this feed · 200 W short/is);
    await b.check('delivered');
    // A withdrawal reopens the request. No switch, disconnection, start
    // or credit can result from the change of volunteer.
    await b.tap('crew-'+request.event_id+'-Standing down');
    await b.draft(/Standing down.*connected feed stays in place/is);
    await b.press('.confirm-back .solid');
    await a.wait("$('.hc-card')?.innerText.includes('Vela · Standing down')");
    await b.wait("$('.hc-card')?.innerText.includes('You · Standing down')");
    assert.equal(relay.log.length,++replies);
    assert.match(await a.text(),/No volunteer.*Vela · Standing down.*Raid holds.*Vela connected a feed · 1 kW now/is);
    assert.match(await b.text(),/No volunteer.*Standing down.*Your 1 kW feed is connected here/is);
    assert.equal(receipts(),2);
    await a.check('withdrawn');
    await b.tap('crew-'+request.event_id+'-I can help');
    await b.draft(/I can help.*sends no power/is);
    await b.press('.confirm-back .solid');
    await a.wait("$('.hc-card')?.innerText.includes('Vela · I can help')");
    assert.equal(relay.log.length,++replies);
    assert.match(await a.text(),/1 volunteer.*Vela connected a feed/is);
    // Power and flight reports arrive independently. Once the blockade
    // lifts, only Nova may start Greybox. Dilution can still stop her.
    relay.blockade(false);
    await a.read('x.empire.refresh("1-340")');
    for (const p of [a,b]) {
      await p.tap('supply-refresh');
      await p.wait("$('.hc-power')?.innerText.includes('250 W spare')");
    }
    assert.equal(await b.read("!!$('[data-k=supply-start]')"),false);
    assert.match(await a.text('.hc-power'),/Start Greybox · ⚡/);
    await a.check('restart');
    relay.joinStation();
    await a.tap('supply-start');
    await a.wait("!!$('[data-k=supply-refresh]') && !$('.hc-power')?.innerText.includes('250 W spare')");
    await a.check('diluted');
    relay.blockade(true);
    await a.read('x.empire.refresh("1-340")');
    await gridUpdate(b,'7-4-5','3');
    await b.wait("$('.hc-power')?.innerText.includes('The colony changed')");
    assert.doesNotMatch(await b.text('.hc-power'),/250 W spare/);
    for (const p of [a,b]) {
      await p.tap('supply-refresh');
      await p.wait("$('.hc-power')?.innerText.includes('3 connected')");
      assert.match(await p.text('.hc-power'),/3 connected · 700 W each.*100 W short.*The raid still blocks.*Another 334 W at Sundown would cover the gap/is);
      assert.equal(await p.read("!!$('[data-k^=supply-route-]')"),false);
      await p.check('shared');
    }
    assert.match(await a.text('.hc-power'),/Vela connected a feed · 1 kW now/);
    assert.match(await b.text('.hc-power'),/Your 1 kW feed is connected here/);
    // Another source replaces the feed. A historical receipt and the same
    // live share are insufficient once Vela's supply goes somewhere else.
    relay.divert();
    await a.tap('supply-refresh');
    await a.wait("$('.hc-power')?.innerText.includes('No recent crew feed verified')");
    assert.doesNotMatch(await a.text('.hc-power'),/Vela/);
    assert.equal(relay.log.length,replies);
    await a.tap('crew-supply');
    console.log('Power needed · stale review, delivery, shared shortfall, remaining raid and withdrawn aid passed');
  }
  await b.tap('crew-'+request.event_id+'-watch');
  await b.wait("location.pathname.endsWith('/live/1-340') && !!$('.voyage[data-mode=watch]') && x.empire.players.get('1-340')?.structs.has('5-15')");
  await b.wait("x.screens().live.field?.inspectedId==='5-15' && !!$('.hf-info')");
  assert.match(await b.text('.hf-info'),/Greybox.*5\/6 done.*Orbit blocked/is);
  assert.equal(await b.read("!!$('[data-k=order-step], .hl-pin[data-state=open], [data-k=field-raid]')"),false);
  await b.check('called-rig','visit');
  assert.equal(await b.read("x.empire.players.get('1-340').account"),-1);
  assert.equal(await b.read('x.wallet.active.playerId'),pilots[1].id);
  await b.tap('Return to call');
  await b.wait("$('.hc-card')?.innerText.includes('You · I can help')");
  assert.match(await b.text(),/Power needed.*(?:Helion|Nova’s world)/);
  assert.doesNotMatch(await b.text(),/Step credited/);
  await b.tap(power?'crew-supply':'crew-rig-check');
  await b.wait("$('.hc-rig')?.innerText.includes('Raid holds')");
  const routes=()=>relay.requests.filter(path=>path==='/structs/allocation').length;
  const reads=routes();
  const change=height=>b.read(`(()=>{
    const tx={height:${height},time:Date.now(),hash:'C'.repeat(64),events:[{
      type:'EventProduction',data:{production:{structId:'5-15',playerId:'1-340'}}}]};
    for (const receive of x.live.txL) receive(tx);
  })()`);
  // An event announces a change. The old reading is immediately stale.
  // A node behind that event cannot yet say what actually happened.
  await change(1002);
  await b.wait("$('.hc-rig')?.innerText.includes('No matching report')");
  assert.doesNotMatch(await b.text('.hc-rig'),/Raid holds|credit|Working/i);
  relay.advance('working');
  await change(1003);
  await b.wait("$('.hc-rig')?.innerText.includes('Shift started · power unverified')");
  assert.doesNotMatch(await b.text('.hc-rig'),/Working|Step credited/);
  if (power) {
    assert.equal(routes(),reads,'An observer can follow the shift without reopening a quote');
    assert.match(await b.text('.hc-power'),/The colony changed/);
    await b.check('shift-started');
    await b.tap('crew-supply');
  }
  // The selected rig alone may inherit its owner's solved flag from another
  // rig. Give the observer inconsistent answers, then matching ones.
  relay.advance('credited');
  relay.mismatch();
  await b.tap('crew-rig-check');
  await b.wait("$('.hc-rig')?.innerText.includes('No matching report')");
  assert.doesNotMatch(await b.text(),/Step credited/);
  assert.ok(relay.requests.includes('/structs/production/player/1-340'));
  relay.advance('credited');
  await change(1004);
  await b.wait("$('.hc-rig')?.innerText.includes('Step credited today')");
  await a.read('x.empire.refresh("1-340")');
  await a.wait("$('.hc-rig')?.innerText.includes('Refining shift complete today')");
  for (const p of [a,b]) {
    assert.equal(await p.read("!!$('.hc-credit')"),true);
    assert.equal(await p.read("!!$('.hc-lamps')"),false,'A closed shift cannot imply a payout');
  }
  assert.match(await b.text(),/Nova can close the call/);
  assert.equal(relay.log.length,replies,'Only the production reading changed');
  await b.check('verified');
  await a.tap('crew-/live/1-340/5-15');
  await a.wait("!!$('[data-k=rig-call]') && !$('.hl-drawer,.toast')");
  await a.check('credited-rig',true);
  await a.tap('rig-call');
  await a.wait("$('.hc-rig')?.innerText.includes('Refining shift complete today')");
  assert.equal(relay.log.length,replies,'Viewing a call does not close it');
  // Vela has a reply in hand. The owner closes the call before the
  // approval. Wait for the incoming close to clear Vela’s world marker.
  await b.tap('crew-'+request.event_id+'-Standing down');
  await b.draft(/Standing down/);
  await a.tap('crew-'+request.event_id+'-Thanks, crew · Call closed');
  await a.draft(/Nova.*Close your call.*Thanks, crew/s);
  await a.press('.confirm-back .solid');
  await b.wait(`!x.screens().live.net.crew.some(c=>c.id==='help:${request.event_id}')`);
  await b.press('.confirm-back .solid');
  await b.wait("$('.hc-card')?.innerText.includes('Closed with thanks')");
  assert.match(await b.text(),/Call ended. No reply sent/);
  await a.wait("$('.hc-card')?.innerText.includes('Closed with thanks')");
  assert.equal(relay.log.length,replies+1);
  assert.equal(relay.log[replies].sender,request.sender);
  assert.equal(relay.log[replies].content['m.relates_to']['m.in_reply_to'].event_id,request.event_id);
  await a.check('closed');
  await a.wait("!$('[data-k=rig-call]')");
  await b.tap('crew-back');
  await b.wait("$('.hc-summary')?.innerText.includes('0 calls unfilled')");
  assert.equal(await b.read("!!$('.hc-world')"),false);
  await b.check('returned');
  // A second approved call reaches its audience, but its delayed echo
  // cannot reopen a panel or steal the caller's focus after leaving it.
  await a.escape();
  await a.wait("!!$('[data-k=crew-Calls]')");
  await a.tap('crew-Calls');
  await a.tap('crew-Scout orbit');
  await a.draft(/Scout orbit/);
  await holdSend();
  await a.tap('Close');
  await a.wait("!$('.hl-drawer')");
  relay.release();
  await b.wait("$('.hc-world')?.innerText.includes('Scout orbit')");
  const sent=replies+2;
  assert.equal(relay.log.length,sent);
  assert.equal(await a.read("!!$('.hl-drawer')"),false);
  assert.equal(await b.read("!!$('[data-k=crew-back]')"),false);
  assert.deepEqual(await a.read('[x.txq.jobs.length,x.wallet.active.playerId,window.blockedWrites]'),[0,pilots[0].id,[]]);
  await b.check('new-call');
  assert.deepEqual(relay.joins,['@1-340:crew.invalid']);
  const scout='crew-read-'+relay.log[sent-1].event_id;
  await b.tap(scout);
  await b.tap('crew-scan');
  await b.wait("$('.hc-scout')?.innerText.includes('Your scan · 0 visiting fleets')");
  assert.equal(relay.log.length,sent,'A private scan does not send a report');
  await b.tap('crew-share-scan');
  await b.draft(/Vela.*Nova.*Orbit scan · 0 visiting fleets/s);
  await b.press('.confirm-back .ghost');
  assert.equal(relay.log.length,sent);
  await b.tap('crew-share-scan');
  await b.draft(/0 visiting fleets/);
  relay.advance('blockade');
  await b.press('.confirm-back .solid');
  await b.wait("$('.hc-scout')?.innerText.includes('Nothing sent')");
  assert.equal(relay.log.length,sent,'A new visitor invalidates consent');
  assert.equal(await b.read("!!$('[data-k=crew-share-scan]')"),false);
  await b.tap('crew-scan');
  await b.wait("$('.hc-scout')?.innerText.includes('Your scan · 1 visiting fleet')");
  await b.tap('crew-share-scan');
  await b.draft(/Orbit scan · 1 visiting fleet · /);
  await b.press('.confirm-back .solid');
  await b.wait("$('.hc-scout')?.innerText.includes('You reported')");
  assert.equal(relay.log.length,sent+1);
  const scan=relay.log[sent].content;
  assert.equal(scan['m.relates_to']['m.in_reply_to'].event_id,relay.log[sent-1].event_id);
  assert.equal(scan['xyz.structs.guild_watch'],undefined);
  assert.doesNotMatch(JSON.stringify(scan),/Helion|Greybox|9-506|2-80|5-15|https?:.*\/watch/);
  await b.check('shared-scan');
  for(const {content} of relay.log)
    for(const field of ['body','formatted_body']) assert.doesNotMatch(content[field] || '',/\b\d+-\d+\b|slot \d+|\bday \d+/i);
  await a.tap('Bridge menu');
  await a.tap('crew');
  await a.tap(scout);
  await a.wait("$('.hc-scout')?.innerText.includes('Vela reported')");
  assert.match(await a.text(),/No volunteer yet.*Vela reported · 1 visiting fleet/s);
  assert.doesNotMatch(await a.text('.hc-scout'),/credit|working|clear|hostile|attack/i);
  relay.advance('credited');
  await a.tap('crew-scan');
  await a.wait("$('.hc-scout')?.innerText.includes('Your scan · 0 visiting fleets')");
  assert.match(await a.text('.hc-scout'),/Vela reported · 1 visiting fleet.*Your scan · 0 visiting fleets/s);
  assert.equal(await a.read("!!$('[data-k=crew-share-scan]')"),false);
  assert.equal(relay.log.length,sent+1,'The caller rechecks independently of the scout');
  await a.check('recheck');
  await a.read('x.empire.refresh("1-340")');
  await a.tap('crew-back');
  await a.tap(key);
  assert.match(await a.text(),/Power needed.*Closed with thanks/s,'Pick the original request even after another arrived');
  await a.tap('crew-/live/1-340/5-15');
  await a.wait("/Greybox/i.test($('.hf-info')?.innerText) && !!$('[data-k=rig-support]')");
  assert.match(await a.text('.hf-info'),/done today/i);
  assert.ok(await a.read("!$('.hl-drawer') && location.pathname.endsWith('/live')"));
  assert.deepEqual(await a.read('[x.txq.jobs.length,x.wallet.active.playerId,window.blockedWrites]'),[0,pilots[0].id,[]]);
  if (escort) await escortDesign(a,b,relay);
  assert.deepEqual(relay.failures,[]);
  for(const p of profiles) assert.deepEqual(p.problems,[]);
  console.log('Helion · two isolated phones, scoped rig call, volunteer, visit, independent credit, acknowledgment, interrupted scout preview and fresh orbit check passed');
}

const site=await serveSite();
const profiles=[];
let relay;
try {
  const url=new URL(site.base);
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname));
  relay=await startRelay(url.origin,{power});
  await roundTrip(site,relay,profiles);
} finally {
  await Promise.allSettled(profiles.map(b=>b.close()));
  await relay?.close();
  await site.close();
}
