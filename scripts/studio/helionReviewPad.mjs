/** Real Helion drawers and reviews with a virtual controller. No keys,
 * network writes or signer. Only the last, deliberate approval is recorded. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,PAD_STUB,padPress,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';
import {installLife} from './lifeFixture.mjs';
import {installShift} from './shiftFixture.mjs';

function officer() {
  const {store,txq,wallet}=window.__structs,{p,orders}=window.fixture;
  if (!txq.paused || txq.jobs.length || wallet.active.address!=='fixture') throw Error('Offline commander required');
  // The roster needs to see an available queue. Never insert a job into it.
  txq.enqueue=msg=>orders.push(msg);
  txq.paused=false;
  const guild={id:p.guildId,owner:p.playerId,entryRank:'10',entrySubstationId:'4-5',joinInfusionMinimumBypassByRequest:'permissioned'};
  const recruit={playerId:'1-620',guildId:p.guildId,joinType:'request',registrationStatus:'proposed',proposer:'1-620'};
  store.players.set(recruit.playerId,{id:recruit.playerId,name:'Nimbus'});
  const fetchFixture=window.fetch;
  window.fetch=async (r,o={})=>{
    if ((o.method || r.method || 'GET')!=='GET') throw Error('Offline exercise');
    switch(new URL(r.url || r,location.href).pathname) {
      case '/structs/guild/0-5': return Response.json({Guild:guild});
      case '/structs/address/fixture': return Response.json({address:p.address,playerId:p.playerId,permissions:'512'});
      case '/structs/player/1-620': {
        // Begin from a cached list. The review requires the fresh profile
        // and station after the name refresh below.
        const Player=store.players.get(recruit.playerId);
        if (Player.name==='Nimbus') throw Error('Profile unavailable');
        return Response.json({Player,gridAttributes:{capacity:'100000',load:'0',structsLoad:'300000'}});
      }
      case '/structs/owner/1-620/reactor-diversity': return Response.json({stored:{ownerId:recruit.playerId},
        storedCapacity:'100000',usablePrimaryCapacity:'50000',infusionInventoryComplete:true});
      case '/structs/substation/4-5': return Response.json({Substation:{id:'4-5',name:'Inlet',owner:p.playerId},
        gridAttributes:{capacity:'1000000',load:'0',connectionCount:'2',connectionCapacity:'450000',connectionCapacityMaximum:'0'}});
      case '/structs/fleet-depot/by-substation/4-5': return Response.json({depots:[]});
      case '/structs/guild_membership_application': return Response.json({GuildMembershipApplication:[recruit]});
      case '/structs/guild_membership_application/0-5/1-620': return Response.json({GuildMembershipApplication:recruit});
      default:return fetchFixture(r,o);
    }
  };
}

const shots=process.env.STUDIO_REVIEW_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
async function play(site,w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,init:PAD_STUB+'('+offline+')();',
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=expr=>b.evaluate(`(()=>{const $=s=>document.querySelector(s),x=window.__structs,f=window.fixture;return (${expr})})()`);
  const wait=async expr=>{
    for (let end=Date.now()+18000;Date.now()<end;await sleep(80)) {
      assert.deepEqual(b.problems,[]);
      if (await read(expr)) return;
    }
    throw Error(expr+'\n'+await read('document.body.innerText.slice(-900)'));
  };
  const shot=async name=>{
    if (shots) writeFileSync(shots+'/review-'+name+'-'+w+'.jpg',await b.shot('jpeg',90));
  };
  const pad=async (...names)=>{for (const name of names) await padPress(b,name);};
  const key=async (key,modifiers=0,autoRepeat=false)=>{
    for(const type of ['keyDown','keyUp']) await b.send('Input.dispatchKeyEvent',{type,key,code:key,modifiers,autoRepeat,
      windowsVirtualKeyCode:{Enter:13,Tab:9}[key],text:key==='Enter' && type==='keyDown'?'\r':undefined});
  };
  const pick=async name=>{
    const s=JSON.stringify('[data-k="'+name+'"]');
    await wait('$('+s+') && !$('+s+').disabled');
    await read('$('+s+').focus()');
    await pad('A');
  };
  const focus=async s=>{
    const on=await read(`document.activeElement.matches(${JSON.stringify(s)})`);
    assert.ok(on,'Expected focus on '+s+', got '+await read('document.activeElement.outerHTML.slice(0,200)'));
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); (${installLife})(); (${installShift})(); shiftChapter(2)`);
    await wait("!!$('.voyage[data-mode=command]')");
    // Enter from the title using only the controller. A repaint can leave
    // focus on the page. Never interpret the first press as a live order.
    await read("x.navigate('/helion')");
    await wait("!!$('.hl-live.hl-start')");
    await pad('A');
    await wait("!!$('.voyage[data-mode=command] .hl-choice')");
    const primary='.voyage .hl-choice:first-child';
    await pad('DOWN');
    await focus('[data-k="Bridge menu"]');
    await read('document.activeElement.blur()');
    await pad('A');
    await focus(primary);
    await key('Enter',0,true);
    await focus(primary);
    await pad('R');
    assert.ok(await read("!document.activeElement.matches('.hl-choice:first-child,body')"));
    await pad('L');
    await focus(primary);
    // The current choice can be disabled or withdrawn between polls.
    await read("(()=>{const a=document.activeElement;a.disabled=true;f.disabled=a;f.hidden=a.nextElementSibling;if(f.hidden)f.hidden.hidden=true;})()");
    await wait('document.activeElement===document.body');
    await pad('START');
    await focus('.voyage .hl-choice:enabled:not([hidden])');
    await read("(()=>{f.disabled.disabled=false;if(f.hidden)f.hidden.hidden=false;document.activeElement.blur();})()");
    await pad('R');
    await focus(primary);
    await key('h');
    await wait("!!$('.hl-display[hidden]')");
    await pad('A');
    await focus(primary);
    await shot('bridge');
    await read("!!(f.decision=document.activeElement)");
    await read("shiftChapter(0)");
    await wait("$('.voyage')?.dataset.report==='orbit' && !f.decision.isConnected");
    await read('document.activeElement.blur()');
    await key('Enter');
    await focus(primary);
    await pad('B');
    await wait("!!$('.hl-drawer')");
    await read('document.activeElement.blur()');
    await pad('A');
    await focus('[data-k=Close]');
    await pad('B');
    await wait("!$('.hl-drawer')");
    assert.equal(await read('f.orders.length'),0);
    await read("shiftChapter(2)");
    await wait("!!$('[data-k=last-vein]')");
    await pick('last-vein');
    await wait("!!$('[data-k=explore]')");
    await read("!!(f.opener=$('[data-k=explore]'))");
    await pick('explore');
    await wait("!!$('.confirm-back .danger')");
    const cancel='.confirm-back .ghost',check='.confirm-back summary';
    await focus(cancel);
    assert.doesNotMatch(await read("$('.confirm-back').innerText"),/\d+-\d+/);
    assert.ok(await read("[...document.querySelectorAll('.confirm-back :is(button,summary)')].every(el=>el.offsetHeight>=44)"));
    await pad('UP');
    await focus(check);
    await pad('A');
    assert.match(await read("$('.confirm-back').innerText"),/1-340.*2-80/);
    await shot('identity');
    await key('Enter');
    assert.equal(await read("$('.confirm-back details').open"),false);
    await pad('R');
    await focus(cancel);
    await pad('R');
    await focus('.confirm-back .danger');
    await key('Enter',0,true);
    await focus('.confirm-back .danger');
    await key('Tab');
    await focus(check);
    await key('Tab',8);
    await focus('.confirm-back .danger');
    // A blurred window or a stale callback can leave focus behind the review.
    await read('f.opener.focus()');
    await key('Enter');
    assert.equal(await read("document.querySelectorAll('.confirm-back').length"),1);
    await pad('A');
    await focus(check);
    // Repaint the bridge while reviewing. Never send the held button
    // through to the page, or lose the way back to the original action.
    await read("(f.p.ore++,f.touch())");
    await wait('!f.opener.isConnected');
    await pad('B');
    await wait("!$('.confirm-back')");
    await focus('[data-k=explore]');
    assert.equal(await read('f.orders.length'),0);

    await read("window.dispatchEvent(new Event('structs:settings'))");
    await wait("!!$('.settings-back input:focus')");
    await read("[...document.querySelectorAll('.settings-back button')].find(e=>e.textContent==='Reset').focus()");
    await pad('A');
    await focus(cancel);
    await pad('LEFT','B');
    await wait("!$('.confirm-back') && !!$('.settings-back')");
    assert.equal(await read('document.activeElement.textContent'),'Reset');
    await pad('B');
    await focus('[data-k=explore]');

    await b.evaluate(`(${officer})()`);
    await pick('Bridge menu');
    await pick('crew');
    await pick('crew-Members');
    await wait("!!$('.hc-identity summary')");
    const positions=`[...document.querySelectorAll('.hl-drawer button')].map(b=>b.getBoundingClientRect().y)`;
    const rows=await read(positions);
    await read("x.notify({source:'Defense',level:'urgent',text:'Raid started · Vela’s fleet is over Sundown'})");
    await wait("$('.notice-urgent').offsetHeight>0");
    assert.deepEqual(await read(positions),rows,'a raid does not move the officer’s controls');
    assert.deepEqual(await read(`(()=>{
      const r=$('.notice-urgent').getBoundingClientRect();
      return [...document.querySelectorAll('.hl-drawer button,.hc-identity summary')].filter(el=>{
        const b=el.getBoundingClientRect();
        return b.width && b.left<r.right && b.right>r.left && b.bottom>r.top && b.top<r.bottom;
      }).map(el=>el.dataset.k || el.tagName);
    })()`),[],'the raid does not obscure Back, Close or a decision');
    await shot('crew-raid');
    await read("$('.hc-identity summary').focus()");
    await pad('A');
    await read("(x.store.players.get('1-620').name='Nimbus Star',f.touch())");
    await wait("$('.hc-applicant')?.innerText.includes('Nimbus Star')");
    await focus('.hc-identity[open] summary');
    await pad('A');
    await pick('crew-approve-1-620');
    await wait("!!$('.confirm-back .solid')");
    await focus(cancel);
    assert.match(await read("$('.confirm-back').innerText"),/Inlet.*50\sW free/s);
    await pad('L');
    await focus(check);
    await pad('A');
    assert.match(await read("$('.confirm-back').innerText"),/Applicant 1-620/);
    await pad('A','L');
    await focus('.confirm-back .solid');
    await shot('officer');
    await pad('B');
    await focus('[data-k=crew-approve-1-620]');
    await pad('A','A');
    await focus('[data-k=crew-approve-1-620]');
    assert.equal(await read('f.orders.length'),0);
    await pad('A','RIGHT');
    await focus('.confirm-back .solid');
    await pad('A');
    await wait("f.orders.length===1");
    assert.equal(await read('f.orders[0].typeUrl'),'/structs.structs.MsgGuildMembershipRequestApprove');
    assert.equal(await read('f.orders[0].value.playerId'),'1-620');
    await read('x.txq.paused=true');
    await pad('B');
    await wait("!$('.hc-crew') && !!$('.hl-drawer')");
    await pad('B');
    await wait("!$('.hl-drawer')");
    assert.equal(await read('x.txq.jobs.length'),0);
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · bridge controls, interrupted focus, identity, cancellation, nested Settings, officer approval and return');
  } finally {await b.close();}
}
const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  for (const v of [[1360,820,false],[320,568,true],[844,390,true]]) await play(site,...v);
} finally {await site.close();}
