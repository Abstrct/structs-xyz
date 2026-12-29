/** Verify the loopback exercise itself including its controls and network boundary. */
import {strict as assert} from 'node:assert';
import {writeFileSync,mkdirSync} from 'node:fs';
import {openBrowser,sleep} from './cdp.mjs';

const base='http://127.0.0.1:5199/';
const shots=process.env.STUDIO_SHIFT_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
for (const [w,h,mobile] of [[1360,820,false],[390,844,true]]) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:base,reducedMotion:mobile,
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const external=[];
  b.on(({method,params})=>{
    if (method!=='Network.requestWillBeSent') return;
    const {url,method:verb}=params.request;
    if (/^https?:/.test(url) && (!url.startsWith(base) || verb!=='GET')) external.push([verb,url]);
  });
  const read=expr=>b.evaluate(`(()=>{const x=window.__structs,v=x?.screens().live,f=window.fixture,$=s=>document.querySelector(s);return (${expr})})()`);
  const wait=async expr=>{
    for(let i=0;i<200;i++) {
      assert.deepEqual(b.problems,[]);
      const result=await read(expr);
      if (result) return result;
      await sleep(100);
    }
    throw Error('Waiting for '+expr+' · '+await read('document.body.innerText.slice(-750)'));
  };
  const tap=async (selector,touch=false)=>{
    await wait(`!!$('${selector}') && !$('${selector}').disabled`);
    await read(`$('${selector}').scrollIntoView({block:'nearest',behavior:'instant'})`);
    await sleep(80);
    const pt=await wait(`(()=>{const el=$('${selector}');
      if (!el || el.disabled) return;
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return r.width && el.contains(document.elementFromPoint(x,y)) && {x,y};})()`);
    if (touch) {
      await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]});
      await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else for (const type of ['mousePressed','mouseReleased']) await b.send('Input.dispatchMouseEvent',{...pt,type,button:'left',clickCount:1});
    await sleep(320);
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:base});
    await wait("v?.active && $('.hl-dock')?.textContent.includes('200 W short')");
    await sleep(1100);
    if (shots) writeFileSync(shots+'/trial-'+w+'.jpg',await b.shot('jpeg',92));
    await tap('[data-k="/support"]');
    await wait("$('.supply-view')?.textContent.includes('200 W short')");
    await tap('[data-k="load-5-19"]');
    assert.equal(await read('window.fixture.orders.length'),0);
    await tap('[data-k="commit-off"]');
    await wait("window.fixture.p.planet.planetAttributes.planetaryShield==='27'");
    assert.ok(await read("!window.fixture.p.structs.get('5-19').online && window.fixture.p.structsLoad===700000n"));
    await tap('#shift-preview button');
    await wait("$('.hl-dock')?.textContent.includes('Orbit clear')");
    assert.ok(await read("window.fixture.p.structs.get('5-19').online"));
    await tap('#shift-preview button');
    await wait("!!$('[data-k=last-vein]') || !!$('[data-k=explore]')");
    await tap('#shift-preview button');
    await wait("$('.hl-dock')?.textContent.includes('Refine the cargo')");
    const cargo=choice=>read("($('#shift-preview select').value='"+choice+"',$('#shift-preview select').dispatchEvent(new Event('change')))");
    await cargo(4);
    await wait("$('.hl-dock')?.textContent.includes('First cut on a new world')");
    assert.ok(await read("$('.hl-dock .hl-choice')?.textContent.includes('Plan extractor')"));
    await cargo(3);
    await wait("$('.hl-dock')?.textContent.includes('Refine the cargo')");
    await tap('[data-k="/command/refine"]');
    await tap('[data-k="layer-land"]');
    await tap('[data-k="pin-2-240:land:0"]');
    assert.equal(await read('window.fixture.orders.length'),1);
    await tap('[data-k="commit-build"]');
    await wait("window.fixture.p.planet.Planet.land[0]==='5-400'");
    assert.ok(await read("window.fixture.p.structs.get('5-400').typeId===15 && !window.fixture.p.structs.get('5-400').built"));
    await cargo(4);
    await wait("$('.hl-dock .hl-choice')?.textContent.includes('Plan extractor')");
    assert.ok(await read("window.fixture.p.ore===0 && !window.fixture.p.structs.has('5-400')"));
    await tap('#shift-preview button');
    await wait("$('.hl-dock')?.textContent.includes('200 W short')");
    assert.ok(await read("x.txq.paused && !x.pow.settings.enabled && !x.txq.jobs.length && window.fixture.orders.length===2"));

    // Branch from the ordinary practice controls. Use the real game to
    // inspect, compare and start each machine, resetting between attempts.
    const pick=key=>tap('[data-k="'+key+'"]',mobile);
    const shot=async (label,width=w)=>{
      if (shots) writeFileSync(shots+'/trial-watts-'+label+'-'+width+'.jpg',await b.shot('jpeg',92));
    };
    const verify=async (count,running='')=>{
      assert.ok(await read("x.txq.paused && !x.pow.settings.enabled && !x.txq.jobs.length && !$('.confirm-back')"));
      assert.equal(await read('f.orders.length'),count);
      assert.deepEqual(await read(`[f.p.ore,String(f.p.alpha),f.p.planet.gridAttributes.ore,
        Number(f.p.capacity+f.p.connectionCapacity-f.p.load-f.p.structsLoad),
        ...['5-14','5-15'].map(id=>{const step=f.p.steps.get(id);
          return [f.p.structs.get(id).online,step.online,step.progress,step.solvedToday,step.job?.step || 0]})]`),
        [2,'3000000','5',running?150000:650000,
          [running==='5-14',running==='5-14',2,false,running==='5-14'?3:0],
          [running==='5-15',running==='5-15',5,false,running==='5-15'?6:0]]);
    };
    await cargo(5);
    await wait("!!$('[data-k=compare-shifts]') && $('#shift-preview button').textContent==='Reset'");
    assert.equal(await read("$('#shift-preview select').selectedOptions[0].textContent"),'Last watts');
    const compact=async (count,label)=>{
      if (!mobile) return;
      const size=(width,height)=>b.send('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:1});
      await size(320,568);
      await wait("innerWidth===320 && [...document.querySelectorAll('#shift-preview > *:not([hidden])')].every(e=>{const r=e.getBoundingClientRect();return r.left>=0 && r.right<=320 && r.bottom<=44 && r.width>=44})");
      assert.equal(await read("document.querySelectorAll('#shift-preview > *:not([hidden])').length"),count);
      await sleep(450);
      await shot(label,320);
      await size(w,h);
      await wait('innerWidth==='+w);
    };
    await compact(3,'compact');
    await pick('compare-shifts');
    await wait("!!$('.hf-choice')");
    for (const [id,other,name,cost,count] of [['5-14','5-15','Greybox','Mining stops',2],['5-15','5-14','Lasersword','Refining stops',3]]) {
      await pick('tab-home');
      await pick('layer-land');
      await wait("$('.hf-info')?.innerText.includes('650 W free')");
      await pick('pin-'+other);
      await wait("v.field?.inspectedId==='"+other+"' && !!$('[data-k=compare-rig]')");
      await pick('compare-rig');
      await wait("v.field?.inspectedId==='"+id+"' && $('.hf-choice')?.textContent.includes('Leaves 150 W · "+name+" 350 W short')");
      await verify(count);
      await shot('choose-'+(count===2?'mine':'refine'));
      await pick('order-step');
      await wait("f.p.steps.get('"+id+"').online && !x.txq.jobs.length && !$('[data-k=compare-rig]')");
      await pick('pin-'+other);
      await wait("v.field?.inspectedId==='"+other+"' && !!$('[data-k=rig-support]')");
      assert.ok(await read("!$('[data-k=order-step]') && !$('[data-k=compare-rig]')"));
      await pick('rig-support');
      await wait("$('.supply-view[data-short=true]')?.textContent.includes('350 W short')");
      assert.ok(await read("$('.supply-view').textContent.includes('150 W free · 500 W to start')"));
      assert.ok(await read("$('[data-k=load-"+id+"]').textContent.includes('"+cost+"')"));
      await shot('blocked-'+name.toLowerCase());
      await verify(count+1,id);
      await pick('Close');
      if (mobile) await tap('#shift-preview button',true);
      else {
        await read("$('#shift-preview select').focus()");
        for (const key of ['Tab','Enter']) {
          if (key==='Enter') assert.ok(await read("document.activeElement===$('#shift-preview button')"));
          for (const type of ['keyDown','keyUp']) await b.send('Input.dispatchKeyEvent',{type,key,code:key,
            windowsVirtualKeyCode:key==='Tab'?9:13,text:key==='Enter' && type==='keyDown'?'\r':undefined});
        }
      }
      await wait("!!$('[data-k=compare-shifts]') && $('#shift-preview select').value==='5'");
      await verify(count+1);
    }
    assert.deepEqual(await read('f.orders.slice(2).flatMap(j=>j.msgs.map(m=>[m.typeUrl,m.value.structId]))'),
      [['/structs.structs.MsgStructActivate','5-14'],['/structs.structs.MsgStructActivate','5-15']]);
    await cargo(6);
    await wait("!!$('[data-k=cover-drill]') && !!$('[data-k=pin-escort-idea]')");
    await pick('cover-drill');
    await wait("!!$('[data-k=pin-drill-10]') && $('.hf-info').textContent.includes('Archer vs Rolling Thunder')");
    await pick('pin-drill-10');
    await wait("$('.hf-info p').textContent.includes('fire back')");
    assert.equal(await read("!!$('[data-k^=commit-]') || !!$('.confirm-back')"),false);
    assert.equal(await read("f.orders.length"),4);
    await pick('drill-land');
    await wait("$('.hf-info')?.textContent.includes('Longshot vs Breakaway')");
    await tap('#shift-preview button',mobile);
    await wait("!!$('[data-k=cover-drill]') && $('.hf-info').textContent.includes('Archer')");
    await cargo(0);
    await wait("$('.hl-dock')?.textContent.includes('200 W short') && $('#shift-preview button').textContent==='Next'");
    assert.ok(await read("f.p.steps.get('5-14').progress===1 && f.p.structs.get('5-14').online && !f.p.structs.get('5-15').online && f.orders.length===4"));
    await b.send('Page.navigate',{url:base+'?drill'});
    await wait("!!$('[data-k=cover-drill]') && $('#shift-preview select').value==='6'");
    assert.ok(await read("f.orders.length===0 && x.txq.paused && !x.pow.settings.enabled"));
    await pick('cover-drill');
    await wait("!!$('[data-k=drill-water]') && $('.hf-info').textContent.includes('Archer vs Rolling Thunder')");
    await compact(4,'guard');
    // Repeat the same flight. The impact and every reply must be readable
    // in the practice bar even after the bomber has left the world.
    const capture=async (label,width=w)=>{
      if (shots) writeFileSync(shots+'/trial-guard-'+label+'-'+width+'.jpg',await b.shot('jpeg',92));
    };
    const fits=`(()=>{
      const box=$('#shift-preview'),result=$('#flyby-result'),r=result.getBoundingClientRect();
      const visible=el=>el.getClientRects().length;
      return r.height>0 && box.scrollWidth<=innerWidth && r.bottom<=box.getBoundingClientRect().bottom+1 &&
        [...box.querySelectorAll('button,select')].every(el=>el.getBoundingClientRect().bottom<=r.top+1) &&
        [...result.children].every(el=>{
          const b=el.getBoundingClientRect();
          return b.width>0 && b.left>=0 && b.right<=innerWidth && b.bottom<=r.bottom;
        }) &&
        [...document.querySelectorAll('.voyage .vy-head button,.voyage .hf-key')].filter(visible)
          .every(el=>el.getBoundingClientRect().top>=r.bottom-1);
    })()`;
    const reset=async()=>{
      await tap('#shift-preview button',mobile);
      await wait("!!$('[data-k=cover-find]') && !f.p.structs.has('5-420') && f.p.fleet.land[0]===''");
      assert.ok(await read("$('#flyby-result').hidden && !$('#flyby-result').textContent && $('#flyby').textContent==='Flyby'"));
    };
    const flight=async (type,skylight=false,suffix='')=>{
      const count=await read('f.orders.length');
      const posts=count+(type?3:0)+Number(skylight);
      if (type || skylight) {
        await reset();
        await pick('cover-find');
      }
      if (skylight) {
        await pick('pin-5-4');
        await wait("!!$('[data-k=commit-defend]:enabled') && $('.hf-info').textContent.includes('Cannot intercept')");
        await pick('commit-defend');
        await wait("f.p.structs.get('5-4').protectedStructIndex===15 && !!$('[data-k=cover-build]')");
      }
      if (type) {
        await pick('cover-build');
        await pick('pin-escort-'+type);
        await pick('commit-build');
        await wait("f.orders.length==="+(posts-2)+" || !!v.field?.notice");
        assert.equal(await read('v.field?.notice || ""'),'','building the practice escort');
        // The fixture can finish a build a frame before the new pin has
        // replaced its construction preview. Wait for the pilot's view.
        await wait("$('[data-k=pin-5-420]')?.textContent.includes('Off') && f.p.structs.get('5-420')?.built");
        await pick('pin-5-420');
        await pick('commit-on');
        await wait("f.orders.length==="+(posts-1)+" || !!v.field?.notice");
        assert.equal(await read('v.field?.notice || ""'),'','powering up the practice escort');
        await wait("$('[data-k=pin-5-420]')?.textContent.includes('Intercept')");
        await pick('pin-5-420');
        await pick('commit-defend');
        await wait("!!$('[data-k=cover-done]') && f.p.structs.get('5-420')?.protectedStructIndex===15");
        await capture('posted'+suffix);
      }
      assert.equal(await read('f.orders.length'),posts);
      await tap('#flyby',mobile);
      await wait("f.p.steps.get('5-15').underRaid && $('#flyby').disabled && $('#flyby-result').hidden");
      await wait("v.world.battle?.active && v.world.battle.time>.48");
      await capture((type?'intercept':'exposed')+suffix);
      await wait("$('#flyby').textContent==='Inspect' && !f.p.steps.get('5-15').underRaid");
      assert.doesNotMatch(await read("$('.hl-dock').innerText"), /Clear orbit to finish|Inspect Lyra|first in orbit/i);
      const replies=[skylight && 'Skylight',type===10 && 'Longshot'].filter(Boolean);
      const attacker=3-replies.length;
      const hit=({0:'Greybox lost 2 HP · 4/6',8:'Archer lost 2 HP · 1/3',9:'Breakaway lost 1 HP · 2/3',
        10:'Longshot lost 2 HP · 1/3'})[type];
      const expected=[hit,'Rolling Thunder · '+attacker+'/3 HP',replies.length?replies.join(' + ')+' fired back':'No return fire'];
      const result="[...$('#flyby-result').children].map(e=>e.innerText)";
      await wait(fits);
      assert.deepEqual(await read(result),expected);
      await capture('result-'+(type || 'bare')+suffix);
      if (mobile && skylight) {
        await b.send('Emulation.setDeviceMetricsOverride',{width:320,height:568,mobile,deviceScaleFactor:1});
        await wait('innerWidth===320 && '+fits);
        assert.deepEqual(await read(result),expected);
        await capture('result'+suffix,320);
        await b.send('Emulation.setDeviceMetricsOverride',{width:w,height:h,mobile,deviceScaleFactor:1});
        await wait('innerWidth==='+w+' && '+fits);
      }
      assert.deepEqual(await read("[f.p.structs.get('5-15').health,f.p.structs.get('5-420')?.health||0,f.foes.get('5-406').health,f.p.steps.get('5-15').progress]"),
        type?[6,type===9?2:1,attacker,5]:[4,0,attacker,5]);
      await tap('#flyby',mobile);
      await wait("$('.hf-info h2')?.textContent.includes('Greybox')");
      await pick('order-cover');
      await wait(type?"!!$('[data-k=cover-done]')":"!!$('[data-k=cover-build]')");
      await wait(fits);
      assert.deepEqual(await read(result),expected);
      await capture((type?'cost':'wreck')+suffix);
      assert.equal(await read('f.orders.length'),posts);
      assert.ok(await read("x.txq.paused && !x.pow.settings.enabled && !x.txq.jobs.length && !$('.confirm-back')"));
    };
    await pick('field-back');
    await wait("!!$('[data-k=cover-find]')");
    await flight(0);
    await flight(mobile?8:10);
    if (mobile) await flight(10,true,'-paired');
    else {
      await flight(0,true,'-skylight');
      await flight(9,false,'-breakaway');
    }
    await reset();
    await cargo(0);
    await wait("!f.foes.has('5-406') && !f.p.structs.get('5-15').defenders.length && f.p.structs.get('5-19').online");
    assert.deepEqual(external,[]);
    assert.deepEqual(b.problems,[]);
    console.log(w+' · four scenes, shield loss, building, empty hold, both Last watts choices, guard drill, named flyby results, reset and network isolation passed');
  } finally {await b.close();}
}
