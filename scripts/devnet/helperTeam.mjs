/** Two real helper signers on one disposable colony network. The station
 * operator limits the share of power on the loopback node. Every helper,
 * pause and standing order originates in the live bridge. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {privateWorld,joinPilot} from './privateWorld.mjs';

const shots=process.env.STUDIO_OPERATOR_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
await privateWorld(async world=>{
  const {browser,query,seed,api,receipt,guard}=world;
  const {read,until,press,click,pilot}=await joinPilot(world,'Nova');
  const {Player:captain}=await query('player/'+pilot);
  const station=async()=>(await query('substation/'+captain.substationId)).gridAttributes;
  const start=await station();
  const tool=name=>press('rep:'+name);
  const key=(a,name)=>a.address+':'+name;
  const pick=(a,name)=>tool(key(a,name));
  const get=a=>"a.empire.players.get('"+a.playerId+"')";
  const paused=a=>'a.replicants.paused(a.wallet.account('+a.index+'))';
  const jobs=a=>'a.txq.jobs.filter(j=>j.account==='+a.index+')';
  const text=async(selector='.hrp-team')=>{
    const line=await read('$('+JSON.stringify(selector)+')?.innerText');
    assert.doesNotMatch(line,/\b\d+-\d+\b|slot \d+|structs1\w+/i);
    return line;
  };
  async function shot(name) {
    if (shots) writeFileSync(join(shots,'team-'+name+'.jpg'),await browser.shot('jpeg',88));
  }
  async function commander() {
    assert.equal(await read('a.wallet.active.playerId'),pilot);
    assert.equal(await read('a.wallet.active.address'),captain.primaryAddress);
    assert.equal(await read('a.wallet.active.index'),0);
    assert.equal(await read('a.replicants.doctrine.commanderAutopilot || a.replicants.doctrine.delegate'),false);
  }
  async function accept(k,expected) {
    await guard();
    await tool(k);
    await until("!!$('.confirm-back')",10000);
    assert.match(await text('.confirm-back'),expected);
    await click('.confirm-back .danger');
    await until("!$('.confirm-back') && !$('.hrp-team').inert");
  }
  async function found(index,role,name) {
    if (index>1) await tool('tab:foundry');
    await tool('role:'+role);
    await accept('create',new RegExp('Create a '+name+'.*Devnet Guild.*No permission grant.*Shared orders OFF','is'));
    await until("a.replicants.births[0]?.index==="+index+" && (a.replicants.births[0].done || a.replicants.births[0].error)");
    assert.equal(await read("a.replicants.births[0].error || ''"),'');
    const actor=await read('a.replicants.roster.map(({index,address,role,playerId,label})=>({index,address,role,playerId,label}))['+(index-1)+']');
    assert.equal(actor.index,index);
    assert.equal(actor.role,role);
    await until(jobs(actor)+".filter(j=>j.status==='success').length===2 && !!"+get(actor)+"?.fleet?.commandStruct");
    const {Player:player}=await query('player/'+actor.playerId);
    assert.equal(player.primaryAddress,actor.address);
    assert.equal(player.guildId,captain.guildId);
    assert.equal(player.substationId,captain.substationId);
    assert.equal(player.name,actor.label);
    assert.equal((await query('planet/'+player.planetId)).Planet.owner,actor.playerId);
    await commander();
    return {...actor,world:player.planetId,fleet:player.fleetId};
  }
  async function verify(a,extra=[]) {
    // The signer prioritises completions at the head of the queue. Compare
    // actual order creation, not the order currently used for signing.
    const sent=await read(jobs(a)+".sort((a,b)=>a.createdAt-b.createdAt).map(j=>[j.signer,j.playerId,j.status,j.msgs.map(m=>m.typeUrl)])");
    assert.deepEqual(sent,['PlanetExplore','PlayerUpdatePfpClientRenderAttributes',...extra].map(type=>
      [a.address,a.playerId,'success',['/structs.structs.Msg'+type]]));
  }
  async function sequence(address) {
    const {account}=await api('/cosmos/auth/v1beta1/accounts/'+address);
    return BigInt((account.base_account || account).sequence);
  }
  async function cap(list,free) {
    const needs=await Promise.all(list.map(async t=>{
      const {gridAttributes:g}=await query('player/'+t.playerId);
      return BigInt(g.load)+BigInt(g.structsLoad)-BigInt(g.capacity);
    }));
    const limit=free+needs[0];
    assert.ok(limit>0n);
    const height=await seed('alice','structs','substation-update-connection-capacity-maximum',captain.substationId,String(limit));
    assert.equal(BigInt((await station()).connectionCapacity),limit);
    for (const [i,t] of list.entries()) {
      await until(get(t)+'.connectionCapacity==='+limit+'n');
      assert.equal(await read('String('+get(t)+'.capacity+'+get(t)+'.connectionCapacity-'+get(t)+'.load-'+get(t)+'.structsLoad)'),String(limit-needs[i]));
    }
    return height;
  }
  async function reviewProducer(producer) {
    await tool('filter:exceptions');
    await until("document.querySelectorAll('.hrp-id').length===1 && $('.hrp-id').innerText.includes('"+producer.label+"')");
    await pick(producer,'report');
    await until("!!$('[data-k=\"rep:back\"]')");
    const enabled=await read('a.replicants.doctrine.enabled');
    assert.match(await text(),/Producer.*Lasersword needs 200 W more · 500 W to build/is);
    assert.equal((await text()).includes('Construction can start automatically'),enabled);
    await shot(enabled?'short':'held');
    await pick(producer,'watch');
    await until("location.pathname==='/live/"+producer.playerId+"' && !!$('.voyage[data-mode=watch]')");
    await commander();
    await press('tab-home');
    await until("/Colony watch/i.test($('.hf-info')?.innerText)",15000);
    assert.equal(await read("!!$('.hl-pin[data-state=open],.hf-plans,[data-k^=commit-]')"),false);
    await shot('visit');
    await press('Return to helpers');
    await until("!!$('[data-k=\"rep:back\"]') && location.pathname==='/live'");
    assert.ok((await text('.hrp-id')).includes(producer.label));
    await pick(producer,'refresh');
    await until("$('.hrp-result')?.innerText.includes('report updated')");
    assert.match(await text(),/Producer.*Lasersword.*300 W free/is);
    await commander();
    await tool('back');
    await until("document.activeElement?.dataset.k==='rep:"+key(producer,'report')+"'");
    assert.equal(await read("$('[data-k=\"rep:filter:exceptions\"]').getAttribute('aria-pressed')"),'true');
    await tool('filter:all');
  }
  try {
    await commander();
    assert.equal(await read('a.replicants.roster.length'),0);
    assert.equal(await read('a.replicants.doctrine.enabled'),false);
    await press('Bridge menu');
    await press('Replicants');
    const producer=await found(1,'productive','Producer');
    const wing=await found(2,'raider','Raider');
    assert.equal(new Set([captain.primaryAddress,wing.address,producer.address]).size,3);
    assert.equal(new Set([captain.planetId,wing.world,producer.world]).size,3);
    assert.equal(BigInt((await station()).connectionCount),BigInt(start.connectionCount)+2n);
    const signatures=()=>Promise.all([captain.primaryAddress,producer.address,wing.address].map(sequence));
    const initial=await signatures();
    await verify(producer);
    await verify(wing);
    const limited=await cap([producer,wing],300000n);
    await until("/Lasersword/i.test($('.hrp-team')?.innerText) && /Build Gambit/i.test($('.hrp-team')?.innerText)");
    await shot('pair');
    console.log('Independent producer and raider on three distinct worlds · station capped at block '+limited+'.');
    await reviewProducer(producer);
    await verify(producer);
    await verify(wing);
    assert.deepEqual(await signatures(),initial,'Inspection must not change any signing sequence');

    await tool('tab:orders');
    await accept('orders',/Shared orders ON.*helpers.*build.*Producers keep/is);
    await until("$('.hrp-result')?.innerText.includes('Shared orders on.')");
    await tool('tab:crew');
    const builds=jobs(wing)+".filter(j=>j.msgs[0].typeUrl.endsWith('.MsgStructBuildInitiate'))";
    await until(builds+'.length===1',30000);
    await pick(wing,'pause');
    await until(paused(wing));
    assert.equal(await read(paused(producer)),false);
    const stopped=await read('a.live.height');
    await shot('pause');
    const hash=await until(builds+".find(j=>j.status==='success')?.hash");
    const began=await receipt(hash);
    const [startBuild]=(await api('/cosmos/tx/v1beta1/txs/'+hash)).tx.body.messages;
    assert.equal(startBuild.creator,wing.address);
    assert.equal(Number(startBuild.structTypeId),3);
    const {Fleet}=await query('fleet/'+wing.fleet);
    const ship=Fleet[startBuild.operatingAmbit][Number(startBuild.slot)];
    const {Struct:s}=await query('struct/'+ship);
    assert.equal(s.owner,wing.playerId);
    assert.equal(s.locationId,wing.fleet);
    assert.equal(Number(s.type),3);
    console.log('New orders paused near block '+stopped+'. Gambit initiation confirmed at block '+began+'.');
    await reviewProducer(producer);
    const completion=await until(jobs(wing)+".find(j=>j.status==='success' && j.msgs[0].typeUrl.endsWith('.MsgStructBuildComplete'))?.hash",180000);
    const finished=await receipt(completion);
    assert.ok(finished>began && finished>BigInt(stopped));
    const completed=(await api('/cosmos/tx/v1beta1/txs/'+completion)).tx.body.messages;
    assert.equal(completed.length,1);
    const [complete]=completed;
    assert.equal(complete.creator,wing.address);
    assert.equal(complete.structId,ship);
    const {structAttributes:built}=await query('struct/'+ship);
    assert.equal(built.isBuilt,true);
    assert.equal(Number(built.status)&4,4,'Completing a non-producer brings it online in the same order');
    await until('a.live.height>='+(Number(finished)+10));
    await verify(producer);
    await verify(wing,['StructBuildInitiate','StructBuildComplete']);
    const afterBuild=[initial[0],initial[1],initial[2]+2n];
    assert.deepEqual(await signatures(),afterBuild,'Exactly one start and one completion. No independent activation.');
    await tool('filter:work');
    await until("/Gambit · Built · Online/i.test($('.hrp-work')?.innerText)");
    assert.equal(await read("document.querySelectorAll('.hrp-id').length"),1);
    assert.ok((await text('.hrp-id')).includes(wing.label));
    assert.equal(await read(paused(wing)),true);
    await tool('filter:paused');
    await until("/Gambit · Complete/i.test($('.hrp-team')?.innerText)");
    await pick(wing,'report');
    assert.ok((await text('.hrp-id')).includes(wing.label));
    assert.match(await text(),/Paused.*Future decisions are paused/is);
    assert.match(await text('.hrp-work'),/Gambit · Built · Online/i);
    assert.doesNotMatch(await text('.hrp-intent'),/Start Gambit/i);
    assert.match(await text('.hrp-proof'),/Gambit.*Complete/is);
    await shot('complete');
    await tool('back');
    await tool('tab:orders');
    await accept('orders',/Shared orders OFF/is);
    await until('!a.replicants.doctrine.enabled');
    await until("$('.hrp-result')?.innerText.includes('Shared orders off.')");
    await tool('tab:crew');
    await tool('filter:all');
    await pick(producer,'report');
    const restored=await cap([producer,wing],600000n);
    await pick(producer,'refresh');
    await until("/Build Lasersword/i.test($('.hrp-intent')?.innerText)");
    assert.match(await text(),/Orders off.*Build Lasersword.*600 W free/is);
    await shot('restored');
    await until('a.live.height>='+(Number(restored)+10));
    await verify(producer);
    await verify(wing,['StructBuildInitiate','StructBuildComplete']);
    assert.deepEqual(await signatures(),afterBuild,'Restoring power with orders off must stay quiet');
    assert.equal(await read(paused(wing)),true);
    assert.equal(await read(paused(producer)),false);
    assert.equal(await read("a.txq.jobs.some(j=>j.msgs.some(m=>/Grant|Send|Transfer/i.test(m.typeUrl)))"),false);
    assert.equal(await read('location.pathname'),'/live');
    await commander();
    assert.deepEqual(browser.problems,[]);
    console.log('Gambit completed at block '+finished+'. Power restored at '+restored+' with orders off. No producer builds, follow-up orders, grants or transfers.');
    if (!process.argv.includes('--power')) return;

    // Give the producer one construction order, then freeze both pilots.
    // A shortage appears only once the mine exists.
    await tool('back');
    await tool('tab:orders');
    await accept('orders',/Shared orders ON/is);
    await until("$('.hrp-result')?.innerText.includes('Shared orders on.')");
    await tool('tab:crew');
    await until(jobs(producer)+".some(j=>j.msgs[0].typeUrl.endsWith('.MsgStructBuildInitiate'))",30000);
    await pick(producer,'pause');
    await until(paused(producer));
    const builtRig=await until(jobs(producer)+".find(j=>j.status==='success' && j.msgs[0].typeUrl.endsWith('.MsgStructBuildComplete'))?.hash",180000);
    const [rigOrder]=(await api('/cosmos/tx/v1beta1/txs/'+builtRig)).tx.body.messages;
    const rig=rigOrder.structId;
    const inactive=async()=>{
      const {production:work}=await query('production/struct/'+rig);
      assert.equal(work.playerId,producer.playerId);
      assert.equal(work.kind,1);
      assert.equal(work.online,false);
      assert.equal(work.solvedToday,false);
      assert.equal(work.progress,0);
    };
    await inactive();
    await verify(producer,['StructBuildInitiate','StructBuildComplete']);
    const destination=captain.substationId;
    const donor=(await query('address/'+world.address('tp0'))).playerId;
    await seed('tp0','structs','allocation-create',donor,'1000000','--allocation-type','dynamic','--controller',wing.playerId);
    const supply=(await query('allocation')).Allocation.find(f=>f.sourceObjectId===donor && f.controller===wing.playerId && !f.destinationId);
    assert.ok(supply);
    const feed=async()=>(await query('allocation/'+supply.id)).Allocation;
    const grid=await station(),count=BigInt(grid.connectionCount);
    const divert=BigInt(grid.capacity)*9n/10n-BigInt(grid.load)-500000n*count;
    assert.ok(divert>0n);
    await seed('alice','structs','allocation-create',destination,String(divert),'--allocation-type','dynamic');
    assert.equal((await station()).connectionCapacity,'500000');
    const afterRig=[initial[0],initial[1]+2n,initial[2]+2n];
    assert.deepEqual(await signatures(),afterRig);
    await until(get(producer)+'.connectionCapacity===500000n');
    await pick(producer,'report');
    await pick(producer,'refresh');
    await until("!!$('[data-k=\"rep:source\"]') && !$('.hrp-team').inert");
    assert.match(await text(),/Lasersword.*short to start/is);
    await tool('source');
    assert.equal(await read("!!$('[data-k=\"rep:"+key(producer,'supply')+"\"]')"),false);
    await pick(wing,'supply');
    await until("!!$('[data-k=supply-refresh]')");
    assert.match(await text('.hc-power'),/500 W each.*Forecast.*Review 1 kW/is);
    await shot('supply');
    const review=async()=>{
      await guard();
      await press('supply-route-'+supply.id);
      await until("!!$('.confirm-back')");
      const copy=await text('.confirm-back');
      assert.ok(copy.includes('Signing as '+wing.label) && copy.includes('for '+producer.label),copy);
      assert.match(copy,/Paused pilots stay paused.*still needs to start the rig/is);
      await commander();
    };
    await review();
    await click('.confirm-back .ghost');
    await until("!$('.confirm-back')");
    assert.equal((await feed()).destinationId,'');
    assert.deepEqual(await signatures(),afterRig,'Inspecting and declining a feed cannot create an order');
    await review();
    await click('.confirm-back .solid');
    const hashFeed=await until(jobs(wing)+".find(j=>j.status==='success' && j.msgs[0].typeUrl.endsWith('.MsgSubstationAllocationConnect'))?.hash");
    const routed=await receipt(hashFeed);
    const commands=(await api('/cosmos/tx/v1beta1/txs/'+hashFeed)).tx.body.messages;
    assert.equal(commands.length,1);
    assert.equal(commands[0].creator,wing.address);
    assert.equal(commands[0].allocationId,supply.id);
    assert.equal(commands[0].destinationId,destination);
    assert.equal((await feed()).destinationId,destination);
    assert.equal(BigInt((await station()).connectionCapacity),500000n+900000n/count);
    await until("$('.hc-power')?.innerText.includes('feed is connected here')",16000);
    const report=await text('.hc-power');
    assert.ok(report.includes(wing.label+'’s 1 kW feed is connected here'),report);
    assert.ok(report.includes('Power ready · '+producer.label+' still needs to start Lasersword'),report);
    assert.equal(await read("!!$('[data-k=supply-start]')"),false);
    await shot('supplied');
    await until('a.live.height>='+(Number(routed)+10));
    assert.equal(await read(paused(wing)+' && '+paused(producer)),true);
    await inactive();
    await commander();
    await verify(producer,['StructBuildInitiate','StructBuildComplete']);
    await verify(wing,['StructBuildInitiate','StructBuildComplete','SubstationAllocationConnect']);
    assert.deepEqual(await signatures(),[initial[0],initial[1]+2n,initial[2]+3n],'Only the chosen supplier signs once');
    assert.deepEqual(browser.problems,[]);
    console.log('Raider supplied 1 kW at block '+routed+'. Commander unchanged. Both helpers remain paused. No activation or shift credit.');
  } catch (error) {
    await shot('stop');
    console.error(await read("document.body.innerText.slice(-700)"));
    throw error;
  }
},{blockTime:'175ms'});
