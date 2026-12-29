/** Two disposable profiles submit and review guild membership requests on
 * the same private node. Only the founder's invite and policy use the CLI. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {openBrowser} from '../studio/cdp.mjs';
import {privateWorld,joinPilot} from './privateWorld.mjs';
import {found} from './privateGuild.mjs';

const shots=process.env.STUDIO_OPERATOR_SHOTS;
let crew,depot;
async function prestock(world) {
  crew=await found(world,'1000000');
  depot='12-'+crew.second.id.slice(2);
  return depot;
}
async function enlist(world,browser,name) {
  const t=await joinPilot({...world,browser},name);
  const {Player:p}=await world.query('player/'+t.pilot);
  assert.equal(p.primaryAddress,await t.read('a.wallet.active.address'));
  assert.equal(p.name,name);
  await t.until("!a.txq.active.length && !!p?.planet && !!p?.fleet");
  return {...t,browser,player:p};
}
async function show(p) {
  await p.press('Bridge menu');
  await p.click('.vy-more summary');
  await p.press('Guild invitations');
  await p.until("!!$('[data-k=guild-refresh]')");
}
async function capture(p,label) {
  assert.equal(await p.read('location.pathname'),'/live');
  const visible=await p.read("($('.confirm-back') || $('.hl-drawer')).innerText");
  assert.doesNotMatch(visible,/\b\d+-\d+\b|structs1\w+|undefined|null/i);
  if (shots) {
    mkdirSync(shots,{recursive:true});
    writeFileSync(join(shots,'admission-'+label+'.jpg'),await p.browser.shot('jpeg',90));
  }
  return visible;
}

async function exercise(world,other) {
  const {query,browser,guard}=world;
  const {first,second,officer}=crew;
  await officer('substation-fleet-depot-connect',depot,second.entrySubstationId);
  await officer('fleet-depot-update-listing',depot,'9','32000','40000','1');
  const yard=async (share,available)=>{
    const {view}=await query('fleet-depot/'+depot);
    assert.equal(view.supply,share);
    assert.equal(view.draw,'300000');
    assert.equal(view.depot.listings.find(l=>l.typeId==='9').stock,'1');
    assert.equal(view.fills.find(l=>l.typeId==='9').askQuantity,available);
  };
  const a=await enlist(world,browser,'Mara');
  const b=await enlist(world,other,'Nimbus');
  assert.notEqual(a.player.primaryAddress,b.player.primaryAddress);
  await officer('guild-membership-invite',a.pilot);
  await show(a);
  await a.press('guild-accept-'+second.id);
  await a.press('guild-confirm');
  await a.committed('MsgGuildMembershipInviteApprove');
  await a.until("p.guildId==='"+second.id+"' && !$('.hl-curtain') && p.substationId==='"+second.entrySubstationId+"'");
  await show(b);
  const proposals=async()=>((await query('guild_membership_application')).GuildMembershipApplication || [])
    .filter(r=>r.playerId===b.pilot && r.guildId===second.id);
  const stations=()=>Promise.all([first,second].map(async g=>(await query('substation/'+g.entrySubstationId)).gridAttributes));
  const before=await stations();
  await yard('300000','1');
  const unchanged=async()=>{
    const {Player:r}=await query('player/'+b.pilot);
    assert.equal(r.guildId,first.id);
    assert.equal(r.substationId,first.entrySubstationId);
    assert.deepEqual(await stations(),before);
  };
  async function submit(choice) {
    await guard();
    await b.press('guild-refresh');
    await b.press('guild-'+choice+'-'+second.id);
    if (choice==='request') {
      await b.until("!!$('[data-k=guild-confirm]')");
      assert.match(await capture(b,'applicant'),/75\sW short.*sabotaged/is);
    }
    await b.press('guild-confirm');
    const h=await b.committed('MsgGuildMembershipRequest'+(choice==='request'?'':'Revoke'));
    await b.until("!!$('[data-k=guild-refresh]')");
    const rows=await proposals();
    if (choice==='request') {
      assert.equal(rows.length,1);
      assert.equal(rows[0].proposer,b.pilot);
      assert.equal(rows[0].registrationStatus,'proposed');
      assert.equal(rows[0].joinType,'request');
    } else assert.deepEqual(rows,[]);
    await unchanged();
    return h;
  }
  const jobs="a.txq.jobs.filter(j=>j.msgs.some(m=>m.typeUrl.includes('.MsgGuildMembershipRequest')))";
  const action=async verb=>{
    await a.press('crew-'+verb+'-'+b.pilot);
    await a.until("!!$('.confirm-back')",10000);
    const prompt=await capture(a,verb);
    assert.match(prompt,/Nimbus.*Horizon.*Mara/is);
    if (verb==='approve') assert.match(prompt,/rank 101.*Harbor.*Power per connection.*300\sW.*→.*225\sW.*Nimbus.*75\sW short.*sabotaged/is);
    return prompt;
  };
  const commit=async verb=>{
    await guard();
    // Pause only after the reviewed order enters the queue. Reopen a
    // fresh desk before the real order lands, with no local selection.
    if (verb==='Approve') await a.read(`(()=>{
      const off=a.txq.onChange(jobs=>{
        if (jobs.some(j=>j.status==='queued' && j.review?.kind==='membership' && j.review.approve)) {
          off();
          a.txq.setPaused(true);
        }
      });
    })()`);
    await a.click('.confirm-back button.'+(verb==='Approve'?'solid':'danger'));
    if (verb==='Approve') {
      await a.until('a.txq.paused',10000);
      await a.press('Close');
      await a.press('Bridge menu');
      await a.press('crew');
      await a.press('crew-Members');
      await a.until("/Decision in progress/i.test($('.hc-crew')?.innerText)",10000);
      assert.equal(await a.read("!!$('[data-k=crew-yard]')"),false);
      await a.read('a.txq.setPaused(false)');
    }
    const kind='MsgGuildMembershipRequest'+verb;
    const h=await a.committed(kind);
    const hash=await a.read(jobs+".find(j=>j.msgs[0].typeUrl.endsWith('."+kind+"'))?.hash");
    const {tx}=await world.api('/cosmos/tx/v1beta1/txs/'+hash);
    assert.equal(tx.body.messages.length,1);
    const [m]=tx.body.messages;
    assert.equal(m.creator,a.player.primaryAddress);
    assert.equal(m.guildId,second.id);
    assert.equal(m.playerId,b.pilot);
    assert.ok(!m.substationId);
    assert.deepEqual(await proposals(),[]);
    return h;
  };
  const see=async()=>{
    await a.until("$('.hc-applicant')?.innerText.includes('Nimbus') && !!$('[data-k=crew-approve-"+b.pilot+"]')",12000);
    assert.match(await capture(a,'roster'),/Guild member.*Nimbus/is);
  };
  const watch=async()=>{
    await a.press('crew-watch-'+b.pilot);
    await a.until("location.pathname==='/live/"+b.pilot+"' && !!$('.voyage[data-mode=watch]') && !!$('[data-k=\"Return to request\"]')");
    assert.equal(await a.read('a.wallet.active.address'),a.player.primaryAddress);
    await a.press('tab-fleet');
    await a.until("/Fleet watch/i.test($('.hf-info')?.innerText)",10000);
    assert.ok(await a.read("$('[data-k=\"Return to request\"]').offsetWidth>0"));
    if (shots) writeFileSync(join(shots,'admission-visit.jpg'),await a.browser.shot('jpeg',88));
  };

  const asked=await submit('request');
  await a.press('Bridge menu');
  await a.press('crew');
  await a.press('crew-Members');
  await see();
  await a.press('crew-rights');
  await a.until("/Guild members can approve or deny/i.test($('.hc-crew')?.innerText)",5000);
  assert.equal(await a.read('location.pathname'),'/live');
  await a.press('crew-rights');
  await watch();
  const withdrawn=await submit('withdraw');
  await a.press('Return to request');
  await a.until("/original request is no longer available/i.test($('.hc-crew')?.innerText)",12000);
  assert.ok(!await a.read("!!$('[data-k^=crew-approve-],[data-k^=crew-deny-]')"));
  assert.equal(await a.read(jobs+'.length'),0);
  await capture(a,'withdrawn');
  console.log('Nimbus requested entry in block '+asked+' and withdrew during inspection in '+withdrawn+'. No decision offered.');

  await submit('request');
  await a.until("/Membership requests changed/i.test($('.hc-crew')?.innerText)",10000);
  await a.press('crew-refresh');
  await see();
  await watch();
  await a.press('Return to request');
  await a.until("!!$('[data-k=crew-all]')");
  await see();
  await a.read("$('[data-k=crew-approve-"+b.pilot+"]').focus()");
  await action('approve');
  assert.ok(await a.read("document.activeElement.matches('.confirm-back .ghost')"));
  for (const type of ['keyDown','keyUp']) await a.browser.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await a.until("!$('.confirm-back') && document.activeElement?.dataset.k==='crew-approve-"+b.pilot+"'",5000);
  assert.equal(await a.read(jobs+'.length'),0);
  await action('approve');
  await officer('guild-update-join-infusion-minimum-by-request',second.id,'closed');
  await a.click('.confirm-back button.solid');
  await a.until("/rights changed/i.test($('.hc-crew')?.innerText)",10000);
  assert.equal(await a.read(jobs+'.length'),0);
  await unchanged();
  await a.press('crew-refresh');
  await a.until("/View only/i.test($('.hc-crew')?.innerText)",10000);
  assert.ok(!await a.read("!!$('[data-k^=crew-approve-],[data-k^=crew-deny-]')"));
  await officer('guild-update-join-infusion-minimum-by-request',second.id,'member');
  await a.press('crew-refresh');
  await see();
  await action('deny');
  const denied=await commit('Deny');
  await a.until("/Request denied/i.test($('.hc-crew')?.innerText)");
  await unchanged();
  console.log('The founder closed approvals during review. No order sent. After reopening, denial landed in block '+denied+'.');

  await submit('request');
  await a.press('crew-refresh');
  await see();
  const forecast=await action('approve');
  const approved=await commit('Approve');
  await a.until("/Nimbus joined Horizon/i.test($('.hc-crew')?.innerText)",15000);
  assert.equal(await a.read(jobs+'.length'),2);
  await b.until("p.guildId==='"+second.id+"' && p.substationId==='"+second.entrySubstationId+"'",45000);
  const {Player:joined}=await query('player/'+b.pilot);
  assert.equal(joined.guildId,second.id);
  assert.equal(joined.guildRank,second.entryRank);
  assert.equal(joined.planetId,b.player.planetId);
  assert.equal(joined.substationId,second.entrySubstationId);
  const after=await stations();
  for (const i of [0,1]) assert.equal(BigInt(after[i].connectionCount),BigInt(before[i].connectionCount)+(i?1n:-1n));
  for (const s of [before[1],after[1]]) assert.ok(forecast.replaceAll('\u00a0',' ').includes(Number(s.connectionCapacity)/1000+' W'),forecast);
  for (const p of [a,b]) {
    assert.equal(await p.read('location.pathname'),'/live');
    assert.equal(await p.read('a.wallet.active.address'),p.player.primaryAddress);
    assert.deepEqual(p.browser.problems,[]);
  }
  await capture(a,'confirmed');
  await yard('225000','0');
  await a.press('crew-yard');
  await a.until("!!$('[data-k=\"depot:supply\"]')");
  assert.equal(await a.read("$('.fd-yard').value"),depot);
  assert.match(await capture(a,'short'),/75\sW short.*trade halted.*sabotage/is);
  await a.press('depot:supply');
  await a.until("!!$('.trade-station .trade-power') && location.pathname==='/live'");
  console.log('Both pilots predicted 75 W short. Trading stopped with one Breakaway still in storage.');
  console.log('Mara admitted Nimbus at block '+approved+'. Both players, guild, rank and station shares agree.');
}
await privateWorld(async world=>{
  const second=await openBrowser({w:360,h:740,mobile:true},{siteBase:world.base,
    flags:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  try {
    await second.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await exercise(world,second);
  } catch(error) {
    if (shots) {
      mkdirSync(shots,{recursive:true});
      writeFileSync(join(shots,'admission-stop.jpg'),await world.browser.shot('jpeg',88));
    }
    throw error;
  } finally {await second.close();}
},{blockTime:'125ms',prestock});
