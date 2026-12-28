import {strict as assert} from 'node:assert';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,sleep} from './cdp.mjs';

async function run(base,w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:base,reducedMotion:mobile,
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const unexpected=[];
  b.on(({method,params})=>{
    if (method!=='Network.requestWillBeSent') return;
    const {url,method:verb}=params.request;
    if (/^https?:/.test(url) && (!url.startsWith(base) || verb!=='GET')) unexpected.push([verb,url]);
  });
  const read=expr=>b.evaluate(`(()=>{
    const x=window.__structs, scene=x?.screens().live, world=scene?.world, battle=world?.battle,
      play=document.querySelector('#play'),viewer=document.querySelector('#watch');
    return (${expr});
  })()`);
  const wait=async expr=>{
    for(let i=0;i<280;i++) {
      assert.deepEqual(b.problems,[]);
      if (await read(expr)) return;
      await sleep(90);
    }
    throw Error('Waiting for '+expr);
  };
  const snap=async name=>{
    if (process.env.STUDIO_HARBOR_SHOTS) {
      mkdirSync(process.env.STUDIO_HARBOR_SHOTS,{recursive:true});
      writeFileSync(process.env.STUDIO_HARBOR_SHOTS+'/preview-'+name+'-'+w+'.jpg',await b.shot('jpeg',92));
    }
  };
  const press=async (type,x,y)=>{
    if (mobile) await b.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints:type==='End'?[]:[{x,y}]});
    else await b.send('Input.dispatchMouseEvent',{type:'mouse'+({Start:'Pressed',Move:'Moved',End:'Released'})[type],
      x,y,button:'left',buttons:type==='End'?0:1,clickCount:1});
  };
  const tap=async selector=>{
    const [x,y]=await read(`(()=>{
      const el=document.querySelector('${selector}'),r=el.getBoundingClientRect();
      return [r.left+r.width/2,r.top+r.height/2];
    })()`);
    await press('Start',x,y); await press('End',x,y);
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*','ws://*']});
    await b.send('Page.navigate',{url:base});
    await wait("play?.textContent==='Watch raid'");
    await snap('intro');
    assert.ok(await read("x.wallet.state==='empty' && x.txq.paused && scene.p.account===-1 && scene.hud.hidden"));
    assert.ok(await read(`[...viewer.querySelectorAll('button')].every(el=>{
      const r=el.getBoundingClientRect();
      return r.left>=0 && r.right<=innerWidth+1 && r.bottom<=innerHeight &&
        el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    })`),'All viewer controls fit');
    await press('Start',100,180);await press('Move',154,180);await press('End',154,180);
    await wait('Math.abs(world.yaw)>.05');
    await tap('#center');
    await wait('!world.yaw');
    await tap('#clean');
    await wait("viewer.classList.contains('quiet')");
    await press('Start',126,178);await press('End',126,178);
    await wait("!viewer.classList.contains('quiet')");
    await tap('#play');
    await wait("!!battle?.active?.guard && battle.landed");
    await snap('guard');
    await tap('#play');
    await wait("play.textContent==='Continue' && !battle.active");
    await sleep(1200);
    assert.ok(await read("!battle.active && world.damage.smoke.visible && window.fixture.p.structs.get('5-4').health===1"));
    await snap('held');
    await tap('#play');
    await wait("battle.active?.from.typeId===8 && battle.landed");
    await snap('tank');
    await wait("battle.active?.to.id==='5-4' && battle.landed");
    await snap('lost');
    await wait("play.textContent==='Replay raid' && !world.alert && !world.alarm");
    await snap('clear');
    assert.ok(await read("!window.fixture.orders.length && x.txq.paused && x.wallet.state==='empty' && battle.seen.size===9 && world.wing.length===1 && world.damage.smoke.count===12"));
    await tap('#play');
    await wait("battle?.active?.guard && battle.seen.size===1 && world.wing.length===2");
    assert.deepEqual(unexpected,[],'Only local asset reads are allowed');
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · spectator, orbit, hide, hold, nine exchanges and aftermath passed');
  } catch(e) {
    console.error(await read("({text:document.body.innerText.slice(-300),url:location.href,phase:world?.set,alert:world?.alert})"),b.problems.slice(0,4));
    await snap('error');throw e;
  } finally {await b.close();}
}
export async function checkPreview(base) {
  assert.equal(new URL(base).hostname,'127.0.0.1');
  for (const v of [[1360,820,false],[390,844,true],[568,320,true]]) await run(base,...v);
}
