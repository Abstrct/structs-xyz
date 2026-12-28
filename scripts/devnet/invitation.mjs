/* A new pilot leaves the signup guild only after a live invitation. The UI
 * owns every applicant order. Local test keys provide the other guild, its
 * power and its officer. See privateWorld for isolation and cleanup. */
import assert from 'node:assert/strict';
import { joinPilot, privateWorld } from './privateWorld.mjs';
import { found } from './privateGuild.mjs';

// Recompute the per-pilot supply from raw station records independently
// of the client's station flow and review code.
function share(grid,change=0n) {
  const people=BigInt(grid.connectionCount)+change;
  assert.ok(people>0n);
  const cap=BigInt(grid.connectionCapacityMaximum);
  const split=(BigInt(grid.capacity)*9n/10n-BigInt(grid.load))/people;
  return cap>0n && split>cap?cap:split;
}

function compare(text,grid,stations) {
  const values=[...text.matchAll(/([\d.]+) (W|kW|MW) (free|short)/g)];
  assert.equal(values.length,2,text);
  const local=BigInt(grid.capacity)-BigInt(grid.load)-BigInt(grid.structsLoad);
  const expected=[local+share(stations[0]),local+share(stations[1],1n)];
  for (const [i,[,shown,unit,status]] of values.entries()) {
    const exact=Number(expected[i])/({W:1e3,kW:1e6,MW:1e9})[unit];
    assert.equal(status,exact<0?'short':'free');
    assert.ok(Math.abs(Number(shown)-Math.abs(exact))<=(Number(shown)>=100?0.501:0.051),text);
  }
}

await privateWorld(async world=>{
  const {browser,query,api,guard,receipt}=world;
  const {first,second,officer}=await found(world);
  const {read,until,click,press,pilot:id}=await joinPilot(world);
  const summary=()=>read("$('.hc-card')?.innerText");
  const open=async()=>{
    // The commander can open this menu on the first frame of their world.
    // A late planet update must not strand them on the spectator controls.
    await press('Bridge menu');
    await until("!!$('.hl-drawer [data-k=crew]')",8000);
    assert.doesNotMatch(await read("$('.hl-drawer')?.innerText"),/watching ·/i);
    await click('.vy-more summary');
    await until("!!$('[data-k=\"Guild invitations\"]')?.offsetWidth",8000);
    await press('Guild invitations');
    await until("!!$('[data-k=guild-refresh]')");
    assert.equal(await read('location.pathname'),'/live');
  };
  await open();
  const player=()=>query('player/'+id);
  const {Player:pilot,gridAttributes:grid}=await player();
  assert.equal(pilot.guildId,first.id);
  assert.equal(pilot.substationId,first.entrySubstationId);
  const address=await read('a.wallet.active.address');
  assert.equal((await query('address/'+address)).playerId,id);
  const proposals=async()=>((await query('guild_membership_application')).GuildMembershipApplication || [])
    .filter(r=>r.playerId===id && r.guildId===second.id);
  const station=async guild=>(await query('substation/'+guild.entrySubstationId)).gridAttributes;
  const stations=async()=>Promise.all([station(first),station(second)]);
  const before=await stations();
  for(const row of before) assert.equal(BigInt(row.connectionCapacity),share(row));
  const unchanged=async()=>{
    const {Player:p}=await player();
    assert.equal(p.guildId,pilot.guildId);
    assert.equal(p.substationId,pilot.substationId);
    assert.deepEqual(await stations(),before);
  };
  const jobs="a.txq.jobs.filter(j=>j.msgs.some(m=>m.typeUrl.includes('.MsgGuildMembership')))";
  const seen=[];
  async function submit(action) {
    await guard();
    await press('guild-confirm');
    const type='/structs.structs.MsgGuildMembership'+action;
    const hash=await until(jobs+".find(j=>j.status==='success' && j.msgs[0].typeUrl==='"+type+"')?.hash");
    assert.ok(!seen.includes(hash));
    seen.push(hash);
    const height=await receipt(hash);
    const {tx}=await api('/cosmos/tx/v1beta1/txs/'+hash);
    const [msg]=tx.body.messages;
    assert.equal(tx.body.messages.length,1);
    assert.equal(msg['@type'],type);
    assert.equal(msg.creator,address);
    assert.equal(msg.guildId,second.id);
    assert.equal(msg.playerId,id);
    assert.ok(!msg.substationId);
    assert.equal(await read('location.pathname'),'/live');
    return height;
  }
  async function review(choice) {
    await press('guild-'+choice+'-'+second.id);
    await until("!!$('[data-k=guild-confirm]')",7000);
    const text=await summary();
    assert.match(text,/Horizon/);
    assert.doesNotMatch(text,/\b\d+-\d+\b|structs1\w+/);
    if (choice==='request' || choice==='accept') {
      assert.ok(text.includes('rank '+second.entryRank),text);
      assert.match(text,/leave .*join Horizon/is);
      assert.match(text,/Harbor/i);
      assert.ok(text.includes('→'));
      compare(text,grid,before);
    }
    return text;
  }
  const invite=async()=>{
    await officer('guild-membership-invite',id);
    const [row]=await proposals();
    assert.equal(row.joinType,'invite');
    assert.equal(row.registrationStatus,'proposed');
    assert.equal(row.proposer,second.owner);
    await press('guild-refresh');
  };
  const requestText=await review('request');
  assert.match(requestText,/moves you automatically/);
  const start=await submit('Request');
  const [request]=await proposals();
  assert.equal(request.joinType,'request');
  assert.equal(request.registrationStatus,'proposed');
  assert.equal(request.proposer,id);
  await unchanged();
  await review('withdraw');
  const withdrawn=await submit('RequestRevoke');
  assert.ok(withdrawn>start);
  assert.deepEqual(await proposals(),[]);
  await unchanged();
  console.log('Join request and withdrawal · blocks '+start+' and '+withdrawn+', both stations intact');

  await invite();
  await review('accept');
  await officer('guild-membership-invite-revoke',second.id,id);
  await press('guild-confirm');
  await until("!!$('[data-k=guild-list]') && !$('.hc-card')");
  assert.equal(await read(jobs+'.length'),seen.length);
  assert.deepEqual(await proposals(),[]);
  await unchanged();
  await press('guild-list');
  await invite();
  await review('decline');
  const denied=await submit('InviteDeny');
  assert.deepEqual(await proposals(),[]);
  await unchanged();
  console.log('Invitation revoked during review · no order sent. Fresh invitation declined in block '+denied);

  await invite();
  const offer=await review('accept');
  const accepted=await submit('InviteApprove');
  assert.deepEqual(await proposals(),[]);
  const {Player:joined,gridAttributes:afterGrid}=await player();
  assert.equal(joined.planetId,pilot.planetId);
  assert.equal(joined.guildId,second.id);
  assert.equal(joined.guildRank,second.entryRank);
  assert.equal(joined.substationId,second.entrySubstationId);
  const after=await stations();
  for (const [i,change] of [[0,-1n],[1,1n]]) {
    assert.equal(BigInt(after[i].connectionCount),BigInt(before[i].connectionCount)+change);
    assert.equal(BigInt(after[i].connectionCapacity),share(before[i],change));
    assert.equal(BigInt(after[i].connectionCapacity),share(after[i]));
  }
  assert.equal(afterGrid.capacity,grid.capacity);
  assert.equal(afterGrid.load,grid.load);
  assert.equal(afterGrid.structsLoad,grid.structsLoad);
  await until("p.guildId==='"+second.id+"' && p.substationId==='"+second.entrySubstationId+"' && String(p.connectionCapacity)==='"+after[1].connectionCapacity+"'");
  await until("!$('.hl-drawer')");
  await open();
  assert.match(await read("$('.hc-crew').innerText"),/Your crew.*Horizon.*Crew calls/is);
  await press('guild-crew');
  await until("!!$('[data-k=crew-Calls]')");
  const handoff=await read("$('.hc-crew').innerText");
  assert.doesNotMatch(handoff,/Devnet Guild|\b\d+-\d+\b|structs1\w+/i);
  assert.match(handoff,/Horizon/i);
  assert.equal(await read('location.pathname'),'/live');
  assert.equal(await read('a.wallet.active.address'),address);
  assert.equal(await read(jobs+'.length'),seen.length);
  assert.deepEqual(browser.problems,[]);
  console.log('Invitation accepted in block '+accepted+' · '+offer.split('\n').find(s=>s.includes('→'))+
    ', incoming station share '+after[1].connectionCapacity+' mW');
});
