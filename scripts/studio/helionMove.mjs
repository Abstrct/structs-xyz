/** Bring the Riptide choice onto a real, local live bridge. The browser
 * has no keys, spends no charge and cannot reach an external endpoint. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';

function riptide() {
  const f=window.fixture,{p,foes,unit}=f,{store,txq}=window.__structs;
  if (!txq.paused || f.p.address!=='fixture') throw Error('Local commander required');
  const visitor=store.fleets.get('9-506'),escort=foes.get(visitor.commandStruct);
  // Isolate the two weapons. A third ship sits idle in the enemy formation.
  escort.online=false;
  for (const [typeId,ambit] of [[10,'land'],[13,'water']]) {
    const id='5-'+(typeId+100);
    visitor[ambit][0]=id;
    foes.set(id,{...escort,id,typeId,ambit,online:true});
  }
  const ship=p.structs.get(p.fleet.commandStruct);
  ship.ambit='air';
  ship.defenders=['5-9'];
  unit(9,{ambit:'land',slot:0,online:true,status:7,materialized:true,protectedStructIndex:1});
  f.secondInLine=()=>{
    // The same online sub cannot reach home from behind another visitor.
    const front=store.fleets.get('9-511');
    Object.assign(front,{status:'away',locationId:p.planetId,locationListBackward:visitor.id});
    for (const id of ['5-89','5-88']) foes.get(id).online=false;
    visitor.locationListForward=front.id;
    Object.assign(p.planet.Planet,{locationListStart:front.id,locationListCount:'2'});
    foes.get('5-113').online=true;
    f.touch();
  };
  f.touch();
}

const shots=process.env.STUDIO_MOVE_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
async function play(site,w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,reducedMotion:mobile,init:'('+offline+')();',
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=expr=>b.evaluate(`(()=>{const $=s=>document.querySelector(s),v=window.__structs?.screens().live,
    f=window.fixture,field=v?.world.board.view;return (${expr})})()`);
  const wait=async expr=>{
    for (let end=Date.now()+15000;Date.now()<end;await sleep(80)) {
      assert.deepEqual(b.problems,[]);
      const result=await read(expr);
      if (result) return result;
    }
    throw Error(expr+'\n'+await read('document.body.innerText.slice(-650)'));
  };
  const tap=async key=>{
    const point=await wait(`(()=>{const el=$('[data-k="${key}"]');if (!el || el.disabled) return;
      const r=el.getBoundingClientRect(), x=r.x+r.width/2,y=r.y+r.height/2;
      return el.contains(document.elementFromPoint(x,y)) && {x,y};})()`);
    if (mobile) {
      await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else {
      for (const type of ['mousePressed','mouseReleased'])
        await b.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
    }
    await sleep(130);
  };
  const shot=async name=>{
    await sleep(320);
    if (shots) writeFileSync(shots+'/move-'+name+'-'+w+'.jpg',await b.shot('jpeg',92));
    assert.equal(await read('f.orders.length'),0,'preview cannot issue a move');
    assert.equal(await read("f.p.structs.get('5-1').ambit"),'air');
    assert.doesNotMatch(await read("$('.hf-hud').innerText"),/\d+-\d+/);
    assert.ok(await read(`(()=>{
      const head=$('.voyage[data-field] .hl-head'), charge=head?.querySelector('.hl-charge');
      if (!charge || !/^Charge [0-9,]+$/.test(charge.ariaLabel)) return false;
      const n=charge.querySelector('b'), box=n.getBoundingClientRect(), meter=charge.getBoundingClientRect();
      const neighbors=[...head.querySelectorAll('button,.hl-meter')].filter(el=>el!==charge);
      return n.textContent===window.__structs.empire.charge(f.p).toLocaleString('en-US') &&
        box.width>0 && box.height>0 && n.scrollWidth<=n.clientWidth+1 &&
        meter.left>=0 && meter.right<=innerWidth &&
        neighbors.every(e=>{const r=e.getBoundingClientRect();return !r.width || r.right<=meter.left+1 || r.left>=meter.right-1;});
    })()`),'charge meter missing, clipped or overlapping controls');
  };
  const balances=async tactical=>{
    for (const [ore,alpha,charge,grams,short] of [
      [100,1234567,12345,'1.234567 g',['100','1.23g','12.3k']],
      [123456,999999999999,5000000,'999999.999999 g',['123k','999kg','5M']],
      [3,1,99999999,'0.000001 g',['3','1μg','99.9M']],
    ]) {
      await read(`(()=>{Object.assign(f.p,{name:'Phoenix of the East',ore:${ore},alpha:${alpha}n,
        readHeight:100000000,lastAction:100000001-${charge}});f.touch()})()`);
      const full=[String(ore),grams,charge.toLocaleString('en-US')];
      await wait(`$('.hl-charge').ariaLabel==='Charge ${full[2]}'`);
      const result=await read(`(()=>{
        const head=$('.hl-head');
        const controls=[...head.querySelectorAll('button,.hl-meter')].filter(e=>e.offsetWidth).map(e=>e.getBoundingClientRect());
        const visible=[...head.querySelectorAll('.hl-meter b')].filter(e=>e.offsetWidth);
        return {
          fits:controls.every((r,i)=>r.right<=innerWidth+1 && (!i || r.left>=controls[i-1].right-1)) &&
            $('.vy-name').offsetWidth>=40 && visible.every(e=>e.scrollWidth<=e.clientWidth+1),
          labels:[...head.querySelectorAll('.hl-meter')].map(e=>e.ariaLabel),
          visible:visible.map(e=>e.textContent),
        };
      })()`);
      assert.ok(result.fits,w+' px · balances crowded out a number or pilot control');
      assert.deepEqual(result.labels,full.map((v,i)=>['Ore','Alpha','Charge'][i]+' '+v));
      assert.deepEqual(result.visible,(w<=1180?short:full).filter((_,i)=>
        i===1?!tactical || w>430:i!==2 || tactical || w>720));
    }
  };
  const pick=layer=>tap('pin-9-123:'+layer+':command');
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); (${riptide})(); window.__structs.navigate('/live')`);
    await wait("!!$('.voyage[data-mode=command] [data-k=tab-fleet]')");
    await tap('tab-fleet');
    await tap('pin-5-1');
    await tap('order-move');
    await wait("field?.lead?.exposed");
    assert.deepEqual(await read("field.pieces.map(x=>[x.ambit,x.exposed,x.intercept])"),
      [['space',true,false],['land',false,true],['water',true,false]]);
    await shot('routes');
    for(const [layer,guns] of [['space','Longshot + Leviathan'],['water','Leviathan'],['land','Out of their reach']]) {
      await pick(layer);
      await wait(`field?.destination==='${layer}' && $('.hf-info').textContent.includes('${guns}')`);
      assert.equal(await read("$('.hl-pin[data-state=preview] span').textContent"),'Preview');
      assert.equal(await read("v.world.horizon || 'space'"),layer);
      assert.equal(await read("v.field.reader.exchange.arena.structs.get('5-1').Struct.operatingAmbit"),'air');
      const line=await read("$('.hf-info p').textContent");
      assert.ok(line.includes('Interceptors 0 → '+Number(layer==='land')));
      if (layer==='water') assert.doesNotMatch(line,/Longshot/);
      await shot(layer);
    }
    // A stale or incomplete scan cannot promise a gap in the enemy line.
    await read("(v.field.reader.exchange.arena.readAt-=60000,f.touch())");
    await wait("!!$('[data-k=move-scan]') && $('.hf-info').textContent.includes('Range unknown')");
    assert.ok(await read("field.pieces.every(x=>x.exposed==null)"));
    await read("f.foes.get('5-113').ambit='land'");
    await tap('move-scan');
    await wait("!!$('[data-k=move-scan]') && !!v.field.reader.exchange.arena?.issue");
    await shot('uncertain');
    await read("Object.assign(f.foes.get('5-113'),{ambit:'water',online:false}) && true");
    await tap('move-scan');
    await wait("field?.lead?.exposed && field.pieces.find(x=>x.ambit==='water').exposed===false");
    await pick('water');
    await wait("$('.hf-info').textContent.includes('Out of their reach')");
    await shot('dive');
    await read('f.secondInLine()');
    await wait("!!$('[data-k=move-scan]') && $('.hf-info').textContent.includes('Range unknown')");
    await tap('move-scan');
    await wait("$('.hf-info').textContent.includes('No guns in range')");
    assert.ok(await read("v.field.reader.exchange.arena.structs.get('5-113').structAttributes.isOnline"));
    await shot('queue');
    await balances(true);
    await tap('tab-now');
    await wait("!!$('.voyage:not([data-field]) .hl-head')");
    await balances(false);
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · charge meter, Longshot, Leviathan, cover, stale scan, dive and visitor order');
  } finally {await b.close();}
}
const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  for (const view of [[1360,820,false],[390,844,true],[320,568,true],[431,840,true],[568,320,true],[844,390,true]]) await play(site,...view);
} finally {await site.close();}
