/* Optional continuation of depot.mjs. Both captains are new lobby
 * signups in separate disposable profiles on the same stocked world. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute } from 'node:path';
import { promisify } from 'node:util';
import { openBrowser, sleep } from '../studio/cdp.mjs';
import { joinPilot } from './privateWorld.mjs';

async function documents(world,ship) {
  const {home,chain,rpc}=world, root=dirname(home), binary=process.env.STRUCTSD;
  assert.ok(binary && isAbsolute(binary));
  assert.equal(dirname(root),tmpdir());
  assert.match(basename(root),/^helion-world-[A-Za-z0-9]{6}$/);
  assert.equal(basename(home),'stocked');
  assert.match(chain,/^structs-private-\d+-[A-Za-z0-9]{6}-stocked$/);
  assert.ok(chain.endsWith('-'+root.slice(-6)+'-stocked'));
  assert.equal(rpc,'http://127.0.0.1:'+world.ports.RPC_PORT);
  assert.match(ship,/^5-[1-9]\d*$/);
  await world.guard();
  // The stock command uses the reimported chain ID and random RPC port.
  // No signer, signing arguments, inherited credentials or fallback.
  const {stdout}=await promisify(execFile)(binary,[
    'tx','structs','fleet-depot-sell-compute',ship,'--proof-only',
    '--home',home,'--keyring-backend','test','--chain-id',chain,'--node',rpc.replace('http:','tcp:'),
  ],{env:{HOME:root,TMPDIR:root,NO_PROXY:'127.0.0.1'},timeout:180000,killSignal:'SIGKILL',maxBuffer:8192});
  await world.guard();
  const {referenceHeight,proof,nonce}=JSON.parse(stdout);
  assert.ok([referenceHeight,proof,nonce].every(v=>typeof v==='string') &&
    /^[1-9]\d*$/.test(referenceHeight) && /^[a-f0-9]{64}$/.test(proof) && /^\d{1,20}$/.test(nonce));
  return {'Reference block':referenceHeight,'Sale proof':proof,'Nonce':nonce};
}

async function identify(world,ui,name) {
  await world.guard();
  assert.match(ui.pilot,/^1-[1-9]\d*$/);
  const {Player:p}=await world.query('player/'+ui.pilot);
  assert.equal(p.name,name);
  assert.equal(p.guildId,'0-1');
  assert.ok(await ui.read(`location.origin===${JSON.stringify(new URL(world.base).origin)} &&
    location.pathname==='/live' && a.wallet.unlocked && a.wallet.active?.address===p?.address &&
    p.address===${JSON.stringify(p.primaryAddress)} && p.playerId===${JSON.stringify(ui.pilot)} &&
    p.fleet?.id===${JSON.stringify(p.fleetId)} && p.fleet.status==='onStation' &&
    p.fleet.locationId===p.planetId && !a.txq.active.length`));
  return p;
}

async function reload(browser,ui) {
  await browser.send('Page.reload',{ignoreCache:true});
  await sleep(900);
  await ui.until(`p?.playerId==='${ui.pilot}' && !!$('.voyage[data-mode=command]') && !!p.fleet && !a.txq.active.length`);
}

// Inspect only the shipment events and order counts. Never copy the
// signed message or the contents of the approval form to the test log.
async function shipment(ui,ship,side,price) {
  const sale=side==='Sell', event='EventFleetDepotShip'+(sale?'Out':'In');
  const payload=await ui.read(`(()=>{
    const jobs=a.txq.jobs.filter(j=>j.playerId===p.playerId &&
      j.msgs.some(m=>m.typeUrl==='/structs.structs.MsgFleetDepot${side}'));
    if (jobs.length!==1 || jobs[0].status!=='success' || jobs[0].msgs.length!==1) return;
    const events=jobs[0].events || [], records=events.filter(e=>e.type==='${event}');
    if (records.length!==1 || events.some(e=>e.type==='EventStructDestroyed')) return;
    const data=records[0].data;
    const d=data.eventFleetDepotShip${sale?'Out':'In'}Detail ?? data;
    return [d.playerId,d.fleetId===p.fleetId,d.planetId===p.planetId,d.depotId,d.structId,d.typeId,
      d.operatingAmbit,d.slot,d.quantity,d.payment.denom,d.payment.total,d.payment.payerId,d.payment.payeeId,
      Number(d.${sale?'terminalStatus':'initialStatus'})];
  })()`);
  assert.deepEqual(payload,[ui.pilot,true,true,'12-1',ship,'9','land','0','1','uguild.0-1',String(price),
    sale?'12-1':ui.pilot,sale?ui.pilot:'12-1',sale?384:135]);
}

export async function exchangeGuard(world,seller,market) {
  const {home,flagship,replacement:ship,open,balance,fleet,readHull,yard,mint,guild,depot,coin,ask,bid,revised}=market;
  const {browser,base,query}=world;
  const payout=market.handover?31000n:bid;
  // Only the public-facing result after a fresh reload. Never capture
  // setup, preparation, sale documents or any form of order review.
  async function resultFrame(ui,client,name,scene='.fd-arrival') {
    const folder=process.env.STUDIO_DEPOT_SHOTS;
    if (!market.handover || !folder) return;
    await sleep(450);
    assert.ok(await ui.read(`!!$('.voyage[data-mode=command]') && !!$('${scene}') &&
      !$('.confirm-back,.toasts .toast,.vault-back,.trade-station input,.trade-station code') &&
      !/structs1|seed phrase|nonce|proof|password/i.test(document.body.innerText)`));
    writeFileSync(folder+'/'+name+'.jpg',await client.shot('jpeg',91));
  }
  const noSale="!a.txq.jobs.some(j=>j.msgs.some(m=>m.typeUrl.endsWith('MsgFleetDepotSell')))";
  async function prepare() {
    await seller.press('depot:handover');
    await seller.until(`!!$('[data-k="depot:review"]') || $('.fd-actions')?.textContent.includes('paused')`,240000);
    assert.equal(await seller.read(`$('[data-k="depot:review"]')?.innerText.toLowerCase()`),'review sale');
  }
  const load=async id=>BigInt((await query('player/'+id)).gridAttributes.structsLoad);
  const inventory=async stock=>{
    const view=await yard();
    assert.equal(BigInt(view.depot.listings.find(l=>l.typeId==='9').stock),stock);
    assert.equal(BigInt(view.draw),stock*300000n);
  };
  let stage='checking the private seller and escort',other;
  try {
    for (const url of [base,world.lcd,world.rpc,world.guildUrl]) {
      assert.equal(new URL(url).hostname,'127.0.0.1');
      assert.equal(new URL(url).protocol,'http:');
    }
    assert.equal((await identify(world,seller,'Reef')).fleetId,home);
    await shipment(seller,ship,'Buy',revised);
    const before=await load(seller.pilot);
    const guard=(await readHull(ship)).structAttributes;
    assert.ok(guard.isShippedIn && guard.isOnline && Number(guard.health)===3);
    assert.equal('5-'+guard.protectedStructIndex,flagship);
    assert.deepEqual((await readHull(flagship)).structDefenders,[ship]);
    await inventory(0n);

    stage='obtaining sale documents from the stock loopback CLI';
    const fields=market.handover ? null : await documents(world,ship);
    stage='selecting the only guard for handover';
    await seller.press('tab-now');
    await open(seller);
    await seller.press('depot:mode:Sell');
    await seller.until(`$('[data-k="depot:mode:Sell"]')?.getAttribute('aria-pressed')==='true'`);
    if (fields) {
      await seller.press('depot:prepare');
      stage='waiting for the selected hull and its documents';
      await seller.until(`$('.fd-actions code')?.textContent.endsWith(' ${ship}')`);
      await identify(world,seller,'Reef');
      for (const [label,text] of Object.entries(fields)) {
        stage='entering '+label;
        assert.ok(await seller.read(`(()=>{
          const el=$('.fd-actions input[aria-label="${label}"]');
          el?.focus();return !!el && !el.value && document.activeElement===el;
        })()`));
        assert.ok(!(await browser.send('Input.insertText',{text})).error);
        assert.ok(await seller.read(`$('.fd-actions input[aria-label="${label}"]')?.value.length===${text.length}`));
      }
    } else {
      stage='preparing and cancelling in the shipyard';
      const clean=async()=>{
        assert.ok(await seller.read(noSale+" && !$('.confirm-back') && !$('.fd-actions code,.fd-actions input')"));
        assert.doesNotMatch(await seller.read("$('.trade-station').innerText"),/\d+-\d+|structs1\w+|uguild|Slot \d|structsd|nonce|proof/i);
        assert.deepEqual((await readHull(flagship)).structDefenders,[ship]);
      };
      await seller.until('a.pow.settings.enabled && a.txq.signerHere');
      await seller.press('depot:handover');
      await seller.press('depot:cancel-handover');
      await seller.until(`!!$('[data-k="depot:handover"]') && !a.pow.preparation`);
      await clean();
      stage='preparing with the in-game crew';
      await prepare();
      await clean();
      assert.equal(await balance(seller.pilot),ask-revised);
      await identify(world,seller,'Reef');
    }
    stage='checking the quote with the depot';
    await seller.press('depot:review');
    const terms=await seller.until("$('.confirm-back')?.innerText",15000);
    stage='reviewing the loss of the only guard';
    assert.match(terms,/Spearpoint loses this guard.*No other guards are assigned/is);
    assert.match(terms,/Frees 75 W and a Land berth.*0\.032 guild tokens.*Retire and sell/is);
    assert.doesNotMatch(terms,/\d+-\d+|structs1\w+|uguild|Slot \d/i);
    if (market.handover) {
      stage='declining a prepared sale without retiring the guard';
      await seller.click('.confirm-back .btn.ghost');
      await seller.until(`!$('.confirm-back') && !!$('[data-k="depot:review"]:enabled')`);
      assert.ok(await seller.read(noSale));
      assert.deepEqual((await readHull(flagship)).structDefenders,[ship]);
      await seller.press('depot:review');
      assert.equal(await seller.until("$('.confirm-back')?.innerText"),terms);

      // The disposable guild lowers its bid after Reef opens the sale.
      // Approving those old terms must leave the guard at its post.
      stage='refusing a late cut to the depot bid';
      await mint('fleet-depot-update-listing',depot,'9',String(payout),String(revised),'1');
      await identify(world,seller,'Reef');
      assert.equal(await seller.read("$('.confirm-back')?.innerText"),terms);
      await seller.click('.confirm-back .btn.danger');
      await seller.until("$('.fd-actions [role=status]')?.textContent.includes('quote changed. No order sent')",8000);
      await seller.until("$('.fd-offer')?.textContent.includes('0.031 guild tokens')",8000);
      assert.ok(await seller.read(noSale+" && !$('.confirm-back')"));
      assert.equal(await balance(seller.pilot),ask-revised);
      assert.equal(await balance(depot),bid+revised);
      assert.equal(await load(seller.pilot),before);
      assert.deepEqual((await readHull(flagship)).structDefenders,[ship]);
      await inventory(0n);
      stage='reviewing the revised bid for the same guard';
      // A full listing refresh may require a new preparation.
      await seller.until(`!!$('[data-k="depot:handover"]:enabled,[data-k="depot:review"]:enabled')`);
      if (await seller.read(`!!$('[data-k="depot:handover"]')`)) await prepare();
      await seller.press('depot:review');
      assert.equal(await seller.until("$('.confirm-back')?.innerText"),terms.replace('0.032 guild tokens','0.031 guild tokens'));
      assert.ok(await seller.read(noSale));
    }
    stage='retiring the guard through Helion';
    await identify(world,seller,'Reef');
    await seller.click('.confirm-back .btn.danger');
    await seller.committed('MsgFleetDepotSell');
    stage='checking seller payment, released power and protection';
    await shipment(seller,ship,'Sell',payout);
    await inventory(1n);
    assert.equal(await balance(seller.pilot),ask-revised+payout);
    assert.equal(await balance(depot),bid+revised-payout);
    assert.equal(await load(seller.pilot),before-75000n);
    assert.equal((await fleet(home)).land[0],'');
    const lead=await readHull(flagship);
    assert.ok(lead.structAttributes.isOnline && !lead.structDefenders.length);
    const gone=await fetch(world.lcd+'/structs/struct/'+ship,{redirect:'error',signal:AbortSignal.timeout(8000)});
    assert.ok(!gone.ok && /object not found/i.test((await gone.json()).message));
    const released=`!p.structs.has('${ship}') && !p.fleet.land[0] && p.structs.get('${flagship}')?.defenders.length===0`;
    await seller.until(released);
    stage='reloading the seller without restoring the retired escort';
    await reload(browser,seller);
    await seller.until(released);
    await shipment(seller,ship,'Sell',payout);
    await seller.press('Bridge menu');
    await seller.press('Fleet Depot');
    await seller.until("!!$('.trade-station .fd-yard')");
    assert.equal(await seller.read(`!!$('[data-k="depot:delivery"]')`),false);
    stage='finding protection from the sale receipt';
    const exposed=await seller.until(`$('[data-k="depot:exposed"]')?.innerText`);
    assert.match(exposed,/last guard sold.*inspect spearpoint.*breakaway sold.*unguarded/is);
    assert.ok(exposed.toLowerCase().includes(market.handover?'0.031 guild tokens':'0.032 guild tokens'));
    assert.doesNotMatch(exposed,/\d+-\d+|structs1\w+|uguild|slot \d/i);
    await resultFrame(seller,browser,'reef-exposed');
    await seller.press('depot:exposed');
    await seller.until(`a.screens().live.field?.inspectedId==='${flagship}'`);
    await seller.press('order-cover');
    await seller.until(`!!$('[data-k="cover-yard"]')`);
    stage='comparing replacement options in the released berth';
    const vacancy='[data-k="pin-'+home+':land:0"]';
    assert.match(await seller.until(`$('${vacancy}')?.title`),/Breakaway · Replace · Land/);
    assert.equal(await seller.read(`$('${vacancy}').dataset.state`),'risk');
    assert.match(await seller.read("$('.hf-info').innerText"),/Breakaway sold/i);
    await resultFrame(seller,browser,'reef-vacancy',vacancy);
    await seller.click(vacancy);
    await seller.until("$('[data-k=pin-escort-9]')?.textContent.includes('Replace')");
    await seller.press('pin-escort-9');
    await seller.until("!!$('[data-k=commit-build]')");
    await seller.press('field-back');
    await seller.press('field-back');
    await seller.press('cover-yard');
    const offer=await seller.until(`$('[data-k="depot:escort:12-1:9"]')?.textContent`);
    assert.ok(offer.includes('0.039 guild tokens'));
    assert.ok(offer.includes((market.handover?'0.008':'0.007')+' guild tokens above sale price'));
    await seller.press('depot:reassess');
    await seller.until(`!!$('${vacancy}') && !$('.hl-drawer')`);
    assert.ok(await seller.read("!a.txq.active.length"));
    await shipment(seller,ship,'Sell',payout);
    await inventory(1n);

    stage='joining the second private pilot';
    other=await openBrowser({w:390,h:844,mobile:true},{siteBase:base,
      flags:['--remote-debugging-address=127.0.0.1','--disable-background-networking',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
    await other.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    const buyer=await joinPilot({...world,browser:other},'Shoal');
    assert.notEqual(buyer.pilot,seller.pilot);
    await buyer.until('!!p?.fleet?.commandStruct && !!p.structs.get(p.fleet.commandStruct)?.online && !a.txq.active.length');
    const {fleetId}=await identify(world,buyer,'Shoal');
    assert.notEqual(fleetId,home);
    const empty=await fleet(fleetId), idle=await load(buyer.pilot);
    assert.equal(empty.land[0],'');
    await mint('vault-send',guild,buyer.pilot,revised+coin);
    assert.equal(await balance(buyer.pilot),revised);
    stage='buying from the restocked depot as the new pilot';
    await open(buyer);
    await buyer.press('depot:mode:Buy');
    await buyer.press('depot:review');
    assert.match(await buyer.until("$('.confirm-back')?.innerText"),/0\.039 guild tokens/);
    await identify(world,buyer,'Shoal');
    await buyer.click('.confirm-back .btn.solid');
    await buyer.committed('MsgFleetDepotBuy');
    stage='checking the new hull, balances and unassigned protection';
    const next=(await fleet(fleetId)).land[0];
    assert.match(next,/^5-[1-9]\d*$/);
    assert.notEqual(next,ship);
    await shipment(buyer,next,'Buy',revised);
    const {Struct:s,structAttributes:a,structDefenders}=await readHull(next);
    assert.equal(s.owner,buyer.pilot);
    assert.equal(s.locationId,fleetId);
    assert.equal(s.type,'9');
    assert.ok(a.isBuilt && a.isOnline && a.isShippedIn && !a.isShippedOut && !a.isDestroyed);
    assert.equal(Number(a.health),3);
    assert.ok(!Number(a.protectedStructIndex) && !structDefenders.length);
    assert.equal((await readHull(empty.commandStruct)).structDefenders.length,0);
    assert.equal(await load(buyer.pilot),idle+75000n);
    await inventory(0n);
    assert.equal(await balance(buyer.pilot),0n);
    assert.equal(await balance(depot),bid+2n*revised-payout);
    assert.equal(await balance(seller.pilot),ask-revised+payout);
    stage='reloading the buyer and inspecting only the new delivery';
    await reload(other,buyer);
    await shipment(buyer,next,'Buy',revised);
    await buyer.press('Bridge menu');
    await buyer.press('Fleet Depot');
    const card=await buyer.until(`$('[data-k="depot:delivery"]')?.innerText`);
    assert.match(card,/Inspect Breakaway\s+Land · 75 W · Unassigned/i);
    await resultFrame(buyer,other,'shoal-delivery');
    await buyer.press('depot:delivery');
    await buyer.until(`a.screens().live.field?.inspectedId==='${next}'`);
    assert.equal(await buyer.read("a.txq.jobs.some(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgStructDefenseSet')))"),false);
    assert.ok(!browser.problems.length && !other.problems.length);
    console.log((market.handover?'Reef refused a stale bid and retired the only guard for 0.031.':'Reef retired the only guard for 0.032.')+
      ' Shoal paid 0.039 for a new, unassigned Breakaway. Both records survived reload.');
  } catch {
    // CLI errors and transaction diagnostics can include the documents.
    throw Error('Private exchange stopped while '+stage+'.');
  } finally { await other?.close(); }
}
