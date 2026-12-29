/** Public view of a deployed fleet. The studio supplies both sides of
 * the orbit and a combat exchange. All inspection uses the built client. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';
import {installLife} from './lifeFixture.mjs';
import {installRaid} from './raidFixture.mjs';

const shots=process.env.STUDIO_OPERATOR_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
async function play(site,w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,init:'('+offline+')();',
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=expr=>b.evaluate(`(()=>{const $=s=>document.querySelector(s),x=window.__structs,scene=x?.screens().live,
    field=scene?.field,trial=window.raidTrial,hud=$('.hf-hud')?.innerText;return (${expr})})()`);
  const until=async expr=>{
    for (const end=Date.now()+20000;Date.now()<end;await sleep(55)) {
      assert.deepEqual(b.problems,[]);
      const value=await read(expr);
      if (value) return value;
    }
    throw Error(expr+' · '+await read('document.body.innerText.slice(-800)'));
  };
  const inspect=async key=>{
    const point=await until(`(()=>{
      const el=$('[data-k="${key}"]');
      if (!el || el.disabled) return;
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return r.width && r.height && el.contains(document.elementFromPoint(x,y)) && {x,y};
    })()`);
    if (mobile) {
      await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else for(const type of ['mousePressed','mouseReleased'])
      await b.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
  };
  const keypress=async (key,code,n)=>{
    const base={key,code,windowsVirtualKeyCode:n},text=key==='Enter'?'\r':key.length===1?key:'';
    await b.send('Input.dispatchKeyEvent',{type:text?'keyDown':'rawKeyDown',...base,text,unmodifiedText:text});
    await b.send('Input.dispatchKeyEvent',{type:'keyUp',...base});
  };
  const check=async name=>{
    assert.ok(await read("!!$('.voyage[data-mode=watch][data-field=raid]') && x.txq.paused"));
    assert.equal(await read('fixture.orders.length'),0);
    assert.equal(await read("!!$('.confirm-back,.hl-drawer,[data-k=return],[data-k=raid-plan],[data-k=raid-orders],[data-k=field-vault],[data-k^=arm-],[data-k^=commit-],.hl-pin[data-state=locked]')"),false);
    assert.ok(await read("!field.source && !field.weapon && !field.targets.length && !scene.pending"));
    assert.doesNotMatch(await read('hud'),/\b\d+-\d+\b|slot \d+|Choose commander|Select your|Check Orders|No counterfire/i);
    assert.deepEqual(b.problems,[]);
    if (shots) writeFileSync(shots+'/raid-watch-'+name+'-'+w+'.jpg',await b.shot('jpeg',88));
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await until("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)},true); (${installTactics})(); (${installLife})(); (${installRaid})();`);
    await read("trial.arrive(),x.navigate('/live/1-340')");
    await until("!!$('.voyage[data-mode=watch] [data-k=tab-fleet]')");
    if (process.argv.includes('--delayed')) {
      await read("window.savedFleet=fixture.p.fleet,fixture.p.fleet=null,fixture.touch()");
      await until("!!scene.p && !scene.p.fleet");
    }
    // The flagship's pre-hit response is already on the wire. A live
    // receipt can beat it to the screen even on the very first visit.
    await read(`(()=>{
      const fetch=window.fetch;
      window.fetch=async(request,init)=>{
        const response=await fetch(request,init);
        if (scene.field?.request && new URL(request.url || request,location.href).pathname==='/structs/struct/5-1') {
          window.fetch=fetch;
          trial.first=scene.field.request;
          await new Promise(resolve=>trial.resume=resolve);
        }
        return response;
      };
    })()`);
    await inspect('tab-fleet');
    if (process.argv.includes('--delayed')) {
      await until("scene.tab==='fleet' && !scene.field");
      await read("fixture.p.fleet=window.savedFleet,fixture.touch()");
    }
    await until("!!trial.resume && field?.request===trial.first && !field.arena");
    await read("trial.fire('incoming')");
    assert.ok(await read('field.request===trial.first && !field.awaiting.size && !field.stage.beat'),
      'Keep the read alive without accepting a hit before identifying the attacker');
    await read('trial.resume()');
    await until("!field.request && field.awaiting.get('5-1')===4 && scene.world.pool.get('5-1')?.health===4");
    assert.equal(await read("fixture.p.structs.get('5-1').health"),6);
    await read("trial.fire('repeat')");
    assert.ok(await read("!field.stage.beat && field.awaiting.size===1"),'Do not replay the arrival shot');
    await read('trial.settle()');
    await inspect('raid-scan');
    await until("!field.request && !field.awaiting.size && scene.world.pool.get('5-1')?.health===4");
    await until("/Raid watch/i.test(hud) && !!$('[data-k=pin-5-89]')");
    assert.match(await read('hud'),/Rill.*Shield 75.*Guns 1/is);
    await check('orbit');
    await inspect('pin-5-4');
    await until("field.inspected==='5-4' && /Nova/i.test(hud)");
    await check('attacker');
    await inspect('pin-5-89');
    await until("field.inspected==='5-89' && /Vela.*1 can intercept/is.test(hud)");
    await check('defender');
    await keypress('Escape','Escape',27);
    await until("!field.inspected && /Raid watch/i.test(hud)");
    await read("$('[data-k=pin-5-4]').focus()");
    await keypress('Enter','Enter',13);
    await until("field.inspected==='5-4' && /Nova/i.test(hud)");
    await read("$('[data-k=pin-5-89]').focus()");
    await keypress(' ','Space',32);
    await until("field.inspected==='5-89' && /Vela/i.test(hud)");
    await keypress('1','Digit1',49);
    await check('keyboard');
    await inspect('raid-surface');
    await until("field.line==='surface'");
    await inspect('pin-5-96');
    await until("field.inspected==='5-96'");
    await check('shield');
    await read('trial.working=true');
    await inspect('raid-surface');
    await inspect('pin-5-94');
    await until("field.inspected==='5-94' && hud.includes('Vela · Land · Mining · Orbit blocks credit')");
    assert.doesNotMatch(await read('hud'),/step \d|\d+\/3 done|\d+%|proof/i);
    await check('mine');
    await inspect('raid-surface');
    await read("trial.fire('counter')");
    await until("!!field.stage.beat && /Resume watch/i.test(hud)");
    await check('exchange');
    await read("trial.settle()");
    await until("!field.stage.beat && !field.request");
    await check('after');
    console.log(w+' × '+h+' · spectator inspected both fleets, shield and counterfire without arming weapons or issuing an order.');
  } catch (error) {
    console.error(await read('document.body.innerText.slice(-850)'),b.problems);
    throw error;
  } finally { await b.close(); }
}

const site=await serveSite();
try {
  await play(site,1280,800,false);
  await play(site,360,740,true);
} finally { await site.close(); }
