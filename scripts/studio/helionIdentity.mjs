/** Guest entry, a locked pilot, verification and order receipts. All
 * accounts and job records are in-memory fixtures. Never unlock a signer. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';
import {installLife} from './lifeFixture.mjs';

const out=process.env.STUDIO_IDENTITY_SHOTS;
if (out) mkdirSync(out,{recursive:true});
const site=await serveSite();
try {
  for (const [w,h,mobile] of [[1360,820,false],[320,568,true]]) {
    const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,
      init:'('+offline+')();localStorage.setItem("structs.muted","1");',
      flags:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost']});
    const read=expr=>b.evaluate(`(()=>{const x=window.__structs,v=x?.screens().live,f=window.fixture,
      p=f?.p,$=q=>document.querySelector(q);return (${expr});})()`);
    const wait=async expr=>{
      for(let i=0;i<220;i++) {
        assert.deepEqual(b.problems,[]);
        if(await read(expr)) return;
        await sleep(90);
      }
      throw Error('Check '+expr+' · '+await read("document.body.innerText.slice(-420)"));
    };
    const tap=async q=>{
      await wait(`!!$('${q}') && !$('${q}').disabled`);
      await read(`$('${q}').scrollIntoView({block:'nearest',behavior:'instant'})`);
      await sleep(130);
      const pt=await read(`(()=>{const a=$('${q}'),r=a.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
        return a.contains(document.elementFromPoint(x,y))?{x,y}:null})()`);
      assert.ok(pt,'Reachable '+q);
      for(const type of ['mousePressed','mouseReleased']) await b.send('Input.dispatchMouseEvent',
        {...pt,type,button:'left',clickCount:1});
      await sleep(250);
    };
    const shot=async id=>{
      if(out) writeFileSync(out+'/identity-'+id+'-'+w+'.jpg',await b.shot('jpeg',90));
    };
    const names=async scope=>{
      const text=await read(`$('${scope}').innerText`);
      assert.doesNotMatch(text,/\b(?:[0-9]-[0-9]+|slot [0-9]+|nonce|proofs?|queued transactions?|structs1\w+|fixture|HD #\d+)\b/i);
      assert.ok(await read("document.documentElement.scrollWidth<=innerWidth"),'viewport overflow');
      return text;
    };
    const account=()=>b.send('Input.dispatchKeyEvent',{type:'keyDown',key:'v',code:'KeyV',windowsVirtualKeyCode:86});
    try {
      await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
      await b.send('Page.navigate',{url:site.base+'/command'});
      await wait("!!$('.lf-guest') && !$('#boot')");
      await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); (${installLife})();`);
      await wait("v?.active && !!$('.voyage[data-mode=command] [data-k=play-orders]')");
      await read(`x.store.planets.set(p.planetId,p.planet.Planet),x.store.players.set(p.playerId,
        {...x.store.players.get(p.playerId),name:'Nova',planetId:p.planetId}),f.touch()`);
      await read("Object.defineProperty(x.wallet,'deviceSealed',{value:true,configurable:true}),f.touch()");
      await tap('[data-k=save-commander]');
      await wait("!!$('.vault .vault-alert')");
      await tap('.vault [aria-label="Close"]');
      await tap('[data-k="Bridge menu"]');
      await wait("!!$('[data-k=save-recovery]')");
      await tap('[data-k=save-recovery]');
      await wait("!!$('.vault .vault-alert') && !$('.hl-drawer')");
      await tap('.vault [aria-label="Close"]');
      await read("Object.defineProperty(x.wallet,'backedUp',{value:true,configurable:true}),f.touch()");
      await wait("!$('[data-k=save-commander]')");
      await read("delete x.wallet.deviceSealed,delete x.wallet.backedUp,f.touch()");
      await account();
      await wait("!!$('.vault .acct details')");
      assert.match(await names('.vault'),/Nova/i);
      assert.match(await names('.vault'),/Helion/i);
      await shot('pilot');
      await tap('.acct summary');
      assert.match(await read("$('.acct details').innerText"),/1-340/);
      assert.equal(await read("$('.acct .addr').textContent"),'fixture');
      await tap('.vault [aria-label="Close"]');
      await read(`Object.defineProperties(x.wallet,{state:{value:'locked'},unlocked:{value:false}})`+'.state');
      await account();
      await wait("!!$('.vault input[type=password]')");
      assert.match(await names('.vault'),/Unlock to take command/i);
      await shot('locked');
      await tap('.vault [aria-label="Close"]');
      await read(`Object.defineProperties(x.wallet,{state:{value:'unlocked'},unlocked:{value:true}})`+'.state');
      // Inject a failed local record into the queue's own listeners. Neither
      // path should show nonce, error internals, or enable an automatic retry.
      for(const unknown of [false,true]) {
        await read(`(()=>{
          const j={playerId:p.playerId,account:p.account,signer:p.address,source:'you',label:'Struct 5-14 proof',
            id:'interrupted'+${unknown},updatedAt:Date.now(),status:'failed',unknown:${unknown},error:'nonce check for 1-340',
            msgs:[{typeUrl:'/structs.structs.MsgStructActivate',value:{structId:'5-14'}}]};
          x.txq.jobs.unshift(j);for(const listener of x.txq.doneL) listener(j);
          $('.tb-notices').click();
        })()`);
        await wait("!!$('.notice-row.attention button')");
        const entry=await names('.notice-row.attention');
        assert.match(entry,/Lasersword/);
        assert.match(entry,unknown?/Outcome unknown/:/Order failed/);
        await tap('.notice-row.attention button');
        await wait("v.panel==='orders' && !!$('.ho-job')");
        assert.equal(await read("!!$('.ops-dock.open')"),false);
        const text=await names('.hl-drawer');
        assert.match(text,/Lasersword/);
        if(unknown) assert.match(text,/Outcome unknown/);
        await shot(unknown?'unknown':'failed');
        assert.equal(await read('f.orders.length'),0);
        await tap('[data-k="Close"]');
      }
      await tap(mobile?'[data-k="play-orders"]':'[data-k="Orders"]');
      await wait("v.panel==='orders'");
      await tap('[data-k="Close"]');
      assert.ok(await read("x.txq.paused && !x.pow.settings.enabled && !f.orders.length && location.pathname==='/live'"));
      await read("Object.defineProperty(x.wallet,'state',{value:'empty'}).state");
      await account();
      await wait("location.pathname==='/lobby' && !!$('.screen.lobby') && !$('.vault-back')");
      assert.deepEqual(b.problems,[]);
      console.log(w+' · named pilot, deliberate identity details, locked vault, two distinct outcomes in Helion, recruit handoff passed');
    } catch(e) {
      await shot('error');throw e;
    } finally {await b.close();}
  }
} finally {await site.close();}
