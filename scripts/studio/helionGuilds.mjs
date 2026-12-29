/** Touch through two invitations over a live fixture. Refresh between HUD
 * frames and replace a power source while the player is looking at it. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline, setup, types } from './landfall.mjs';
import { installTactics } from './bridgeFixture.mjs';

const shots=process.env.STUDIO_GUILD_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
function install() {
  const {p}=window.fixture;
  const {txq,navigate,store}=window.__structs;
  if (p.address!=='fixture' || !txq.paused) throw Error('Offline only');
  window.fixture.home(false);
  Object.assign(p,{storedCapacity:100000n,capacity:50000n,load:0n,structsLoad:400000n,connectionCapacity:450000n});
  store.setGuildNames([{id:'0-5',name:'North Star'}]);
  const guilds=['Aster','Lantern','Spindle','Westwind','North Star'].map((name,i)=>({
    id:'0-'+(i+1),owner:'1-'+(i+2),entryRank:'30',name,entrySubstationId:'4-'+(i+1),
    joinInfusionMinimumBypassByRequest:i===2?'closed':'member'}));
  const apps=window.fixture.invites=['request','invite'].map((joinType,i)=>({joinType,registrationStatus:'proposed',
    guildId:guilds[i].id,playerId:p.playerId,proposer:i?guilds[i].owner:p.playerId,substationId:''}));
  const read=window.fetch;
  window.fetch=async(r,options={})=>{
    if ((options.method || r.method || 'GET')!=='GET') throw Error('Unexpected write');
    const path=new URL(r.url || r,location.href).pathname;
    if (path==='/structs/guild') return Response.json({Guild:guilds});
    if (path.startsWith('/structs/fleet-depot/by-substation/')) return Response.json({depots:path.endsWith('/4-2')?[{
      depot:{id:'12-2',substationId:'4-2',listings:[{typeId:'3',stock:'1',ask:'10',bid:'1',maximum:'1'}]},
      supply:'450000',draw:'400000',height:'120',guildId:'0-2',denom:'uguild.0-2',vaultAddress:'structs1fixture',
      fills:[{typeId:'3',bidQuantity:'0',askQuantity:'1'}]}]:[]});
    if (path==='/structs/guild_membership_application') return Response.json({GuildMembershipApplication:apps});
    if (path.startsWith('/structs/guild/')) return Response.json({Guild:guilds.find(g=>g.id===path.split('/').at(-1))});
    if (path==='/structs/address/fixture') return Response.json({address:p.address,playerId:p.playerId,permissions:'512'});
    if (path==='/structs/player/'+p.playerId) return Response.json({Player:{id:p.playerId,guildId:p.guildId,guildRank:'6',
      planetId:p.planetId,substationId:p.substationId},gridAttributes:{capacity:String(p.storedCapacity),load:String(p.load),structsLoad:String(p.structsLoad)}});
    if (path.startsWith('/structs/substation/')) {
      const id=path.split('/').at(-1);
      return Response.json({Substation:{id,name:id==='4-2'?'Daybreak':'Inlet',owner:'1-7'},
        gridAttributes:{capacity:'1000000',load:'0',connectionCount:'2',connectionCapacity:'450000',connectionCapacityMaximum:'0'}});
    }
    return read(r,options);
  };
  navigate('/live');
}
async function run(site, w, h, mobile) {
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
  const tap=k=>press('[data-k="'+k+'"]');
  async function record(label) {
    await sleep(300);
    assert.doesNotMatch(await read("$('.voyage').innerText"),/\b\d+-\d+\b|\bslot \d+|\b(?:undefined|null)\b/i);
    assert.ok(await read("$('.hl-drawer').scrollWidth<=$('.hl-drawer').clientWidth+2"));
    assert.equal(await read('location.pathname'),'/live');
    if(shots)writeFileSync(shots+'/guild-'+label+'-'+w+'.jpg',await b.shot('jpeg',90));
  }
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await until("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); (${install})();`);
    await until("!!$('.voyage[data-mode=command] [data-k=pilot]')");
    // A new snapshot of the same pilot during a tap is still the same pilot.
    await read(`(()=>{x.empire.players.set(f.p.playerId,{...f.p});x.empire.emit();$('[data-k="Bridge menu"]').click()})()`);
    await until("!!$('[data-k=crew]')");
    assert.match(await read("$('.hl-drawer').innerText"),/Captain/i);
    await press('.vy-more summary');
    await tap('Guild invitations');
    await until("!!$('[data-k=guild-accept-0-2]')");
    assert.equal(await read("!!$('[data-k=guild-request-0-3]')"),false);
    await record('list');
    await tap('guild-withdraw-0-1');
    await until("$('[data-k=guild-confirm]')?.textContent==='Withdraw request'");
    await tap('guild-list');
    await tap('guild-decline-0-2');
    await until("$('[data-k=guild-confirm]')?.textContent==='Decline invitation'");
    await tap('guild-list');
    await tap('guild-request-0-4');
    await until("$('.hc-crew')?.textContent.includes('Approval moves you automatically')");
    await tap('guild-list');
    await tap('guild-accept-0-2');
    await until("$('.hc-crew')?.textContent.includes('100 W free → 50 W short')");
    assert.match(await read("$('.hc-crew').innerText"),/North Star.*Lantern.*rank 30/s);
    assert.match(await read("$('.hc-crew').innerText"),/100 W short.*sabotaged/);
    await record('compare');
    await read("f.invites[1].substationId='4-5'");
    await tap('guild-confirm');
    await until("$('.hc-crew')?.textContent.includes('changed')");
    assert.equal(await read('f.orders.length'),0);
    await record('changed');
    await tap('guild-list');
    await tap('guild-accept-0-2');
    await until("$('.hc-crew')?.textContent.includes('100 W free → 100 W free')");
    assert.doesNotMatch(await read("$('.hc-crew').innerText"),/depot/i);
    await tap('guild-confirm');
    await until("f.orders.length===1");
    assert.deepEqual(await read('f.orders[0].msgs'),[{typeUrl:'/structs.structs.MsgGuildMembershipInviteApprove',
      value:{guildId:'0-2',playerId:'1-340'}}]);
    await tap('guild-list');
    await tap('guild-accept-0-2');
    await until("$('.hc-crew')?.textContent.includes('underway')");
    assert.equal(await read('f.orders.length'),1);
    await read("(()=>{x.empire.players.set(f.p.playerId,{...f.p,guildId:'0-2'});x.empire.emit()})()");
    await until("!$('.hl-drawer')");
    assert.equal(await read('location.pathname'),'/live');
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · snapshot race, requests, rank, power change, invitation and crew handoff passed');
  } finally {await b.close();}
}
const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  for (const view of [[390,844,true],[1360,820,false],[320,568,true]]) await run(site,...view);
} finally { await site.close(); }
