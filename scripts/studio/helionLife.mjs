/* An uneventful shift, a blockade, and the all-clear, seen through the live
 * renderer. This drives only an isolated fixture with no keys or proof work. */
import {strict as assert} from 'node:assert';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';
import {installLife} from './lifeFixture.mjs';

const shots=process.env.STUDIO_LIFE_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
async function run(site,w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,reducedMotion:mobile,
    init:'('+offline+')();localStorage.setItem("structs.muted","1");',
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=code=>b.evaluate(`(()=>{
    const $=s=>document.querySelector(s),x=window.__structs,f=window.fixture,p=f?.p,world=x?.screens().live?.world;
    const rigs=mode=>['5-14','5-15'].every(id=>world.pool.get(id)?.mode===mode && world.pool.get(id)?.industry);
    return (${code});
  })()`);
  const wait=async code=>{
    for(let i=0;i<165;i++) {
      const value=await read(code);
      if (value) return value;
      await sleep(80);
    }
    throw Error('Waiting for '+code);
  };
  const hud=async hidden=>{
    for(const type of ['keyDown','keyUp']) await b.send('Input.dispatchKeyEvent',{type,key:'h',code:'KeyH',windowsVirtualKeyCode:72});
    await wait("$('.voyage .hl-display').hidden==="+hidden);
  };
  const press=async point=>{
    if (mobile) {
      await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else for (const type of ['mousePressed','mouseReleased'])
      await b.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
  };
  const tap=async key=>press(await wait(`(()=>{
    const el=$('[data-k="${key}"]');
    if (!el) return;
    const r=el.getBoundingClientRect(),x=r.x+r.width*.5,y=r.y+r.height*.5;
    return el.contains(document.elementFromPoint(x,y)) && {x,y};
  })()`));
  const frame=async(id,ms=390)=>{
    if (ms) await sleep(ms);
    if (shots) writeFileSync(shots+'/life-'+id+'-'+w+'.jpg',await b.shot('jpeg',94));
    assert.equal(await read('location.pathname'),'/live');
    assert.equal(await read('f.orders.length'),0,'Watching the port must never issue an order');
    assert.deepEqual(b.problems,[]);
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); (${installLife})()`);
    await wait("!!$('.voyage[data-mode=command][data-tab=now][data-lens=home]')");
    if (!mobile) await b.evaluate("window.__structs.engine.setQuality('high')");
    assert.equal(await read('x.engine.reduceMotion'),mobile);
    await wait("rigs('running') && world.wing.length===2 && !!world.patrol && !world.alert");
    await frame('home',650);
    await hud(true);
    await frame('patrol',750);
    const pose=()=>read(`({
      ship:world.pool.get('5-1').root.position.toArray(),
      rigs:['5-14','5-15'].map(id=>{
        const {parts,vapor}=world.pool.get(id).industry;
        // Tumbling ore can briefly have the same projected width. Check
        // the stripe's roll and its mounting height on the gate as well.
        const matrix=parts.instanceMatrix;
        let stripes=0;
        for (let i=0;i<parts.count;i++) {
          if (Math.abs(matrix.getX(i)-.06*Math.cos(Math.PI/6)*Math.cos(.45))<.0001 &&
              Math.abs(matrix.getY(i)+.06*Math.sin(.45))<.0001 &&
              Math.abs(matrix.array[16*i+13]-.209)<.0001) stripes++;
        }
        return {parts:parts.count,vapor:vapor.count,stripes,pose:Array.from(parts.instanceMatrix.array.slice(0,parts.count*16))};
      }),
      sun:world.sun.color.getHex(),
    })`);
    const before=await pose();
    assert.ok(before.rigs.every(r=>!r.stripes),'Open gates do not carry hazard stripes');
    if (!mobile) {
      const at=await read('world.t');
      await wait('world.t>'+String(at+.72));
    } else await sleep(400);
    const after=await pose();
    if (mobile) assert.deepEqual(after,before,'Reduced motion holds the formation still');
    else {
      assert.ok(Math.hypot(...after.ship.map((v,i)=>v-before.ship[i]))>.015,'The home patrol advances');
      for(const [i,rig] of before.rigs.entries())
        assert.notDeepEqual(rig.pose,after.rigs[i].pose,'Each rig actually moves its machinery');
    }

    await read('window.sceneLife.arrive()');
    await wait("world.alert && rigs('held') && !!world.pool.get('9-506')");
    await frame('arrival',mobile?0:330);
    await wait('world.alarm>.9');
    await frame('held',260);
    const held=await pose();
    assert.notEqual(held.sun,before.sun,'The visitor changes the light on the hulls');
    for (const rig of held.rigs) {
      assert.equal(rig.stripes,4,'Each physical gate has four hazard stripes');
      assert.ok(rig.vapor>0,'Work can continue during a blockade');
    }
    await hud(false);
    await wait("$('.voyage').dataset.report==='orbit' && !!$('[data-k=pin-9-506]')");
    await frame('visitor',680);
    await hud(true);
    await read('window.sceneLife.clear()');
    await wait("!world.alert && world.alarm===0 && rigs('running') && !world.pool.has('9-506')");
    await frame('clear');
    const clear=await pose();
    assert.equal(clear.sun,before.sun,'The harbor returns to daylight');
    assert.ok(clear.rigs.every(r=>!r.stripes),'Both gates reopen after the blockade');
    assert.deepEqual(await read("[p.ore,String(p.alpha),...Array.from(p.steps.values(),s=>s.progress)]"),
      [2,'3000000',2,3],'Cycles and a passing fleet do not grant production credit');
    await read('window.sceneLife.power(false)');
    await wait("rigs('off')");
    await frame('power',750);
    assert.equal(await read('world.wing.length'),0,'No patrol with the grid down');
    for (const rig of (await pose()).rigs) assert.equal(rig.parts+rig.vapor,0,'No production effects with the grid down');
    await read('window.sceneLife.power(true)');
    await wait("rigs('running')");
    await hud(false);
    await tap('tab-home');
    await tap('layer-land');
    await wait("world.board.view?.kind==='planet' && rigs('running')");
    await frame('field',650);
    await read('window.sceneLife.arrive()');
    await wait("world.alert && world.alarm>.9 && rigs('held')");
    await frame('field-held');
    await read('window.sceneLife.clear()');
    await wait("!world.alert && world.alarm<.07 && rigs('running')");
    await tap('pin-5-14');
    await wait("$('.voyage').dataset.field==='unit'");
    await tap('Bridge menu');
    await tap('watch-harbor');
    await wait("$('.voyage .hl-display').hidden && world.wing.length===2 && !world.board.view && world.bay.root.visible");
    await hud(false);
    // Let the inspection camera pull back to make room for the controls.
    if (!mobile) await wait('world.t>'+String(await read('world.t+1.1')));
    else await sleep(250);
    // Pick the passing hull itself, clear of its clickable nameplate.
    const hull=await wait(`(()=>{
      const pos=world.pool.get('5-1').root.position.clone().project(world.camera);
      const x=(1+pos.x)*innerWidth*.5, y=(1-pos.y)*innerHeight*.5;
      if (document.elementFromPoint(x,y)?.classList.contains('hl-world') && world.pick(x,y)==='5-1') return {x,y};
    })()`);
    if (!mobile) {
      await b.send('Input.dispatchMouseEvent',{type:'mouseMoved',...hull});
      await wait("world.board.hover==='5-1'");
      await sleep(240);
    }
    await press(hull);
    await wait("$('.voyage').dataset.field==='unit' && world.board.view?.lead?.id==='5-1'");
    assert.equal(await read('f.orders.length'),0);
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · production, '+(mobile?'reduced motion':'patrol')+', blockade, recovery, blackout, Planet field and hull picking passed');
  } catch(err) {
    if (shots) writeFileSync(shots+'/life-error-'+w+'.jpg',await b.shot('jpeg',93));
    console.error(await read(`({text:document.body.innerText.slice(-500),alarm:world?.alarm,alert:world?.alert,
      wing:world?.wing?.length,patrol:!!world?.patrol,models:world && [...world.pool].map(([id,m])=>[id,m.mode,!!m.industry])})`),b.problems);
    throw err;
  } finally {await b.close();}
}
const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  const width=Number(process.env.STUDIO_LIFE_WIDTH);
  const views=[[1360,820,false],[390,844,true]].filter(([w])=>!width || w===width);
  assert.ok(views.length,'Choose STUDIO_LIFE_WIDTH=1360 or 390');
  for(const view of views) await run(site,...view);
} finally {await site.close();}
