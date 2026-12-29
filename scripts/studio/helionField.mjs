/* Play by clicking the scene, including a real raycast on desktop and touch.
 * The fixture has no signing key, no proof workers, and captures every order. */
import {strict as assert} from 'node:assert';
import {mkdirSync,writeFileSync} from 'node:fs';
import {openBrowser,serveSite,sleep,PAD_STUB,padPress} from './cdp.mjs';
import {offline,setup,types} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';

const shots=process.env.STUDIO_FIELD_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});

// Find a point on the mesh near its projected label, outside all DOM controls.
// This probes the actual view. Selection still goes through mouse/touch events.
async function meshPoint(id) {
  const world=window.__structs.screens().live.world;
  if (!world.pins.some(pin=>pin.id===id)) return;
  // Threat reads can redraw the pad and shift its projection by a few
  // pixels. Test an interior touch on the rendered surface rather than
  // the first edge pixel of an object that is still being placed.
  const {x:px,y:py}=world.project(id);
  await new Promise(requestAnimationFrame);
  const p=world.project(id);
  if (!p.visible || Math.hypot(p.x-px,p.y-py)>2) return;
  const stage=document.querySelector('.voyage .hl-world');
  if (!stage) return;
  const test=(x,y)=>document.elementFromPoint(x,y)===stage && world.pick(x,y)===id;
  for (const dy of [-40,-29,-56,-19,-10,-77,-4,-99,-125,0,15,45]) {
    for (const dx of [0,-10,10,-22,22,-35,35,-54,54]) {
      const x=Math.round(p.x+dx),y=Math.round(p.y+dy);
      if (test(x,y) && test(x-3,y) && test(x+3,y) && test(x,y-3) && test(x,y+3)) return {x,y};
    }
  }
}

async function run(site,w,h,mobile) {
  const b=await openBrowser({w,h,mobile,dpr:1},{siteBase:site.base,reducedMotion:mobile,
    init:'('+offline+')();localStorage.setItem("structs.muted","1");',
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read=code=>b.evaluate(`(()=>{const $=s=>document.querySelector(s), f=window.fixture; return (${code})})()`);
  const wait=async code=>{
    for(let i=0;i<100;i++) {
      const result=await read(code);
      if (result) return result;
      await sleep(80);
    }
    throw Error('Waiting for '+code);
  };
  const patch=code=>read('(()=>{'+code+';f.touch()})()');
  const press=async point=>{
    if (mobile) {
      await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else {
      await b.send('Input.dispatchMouseEvent',{...point,type:'mouseMoved'});
      for (const type of ['mousePressed','mouseReleased'])
        await b.send('Input.dispatchMouseEvent',{...point,type,button:'left',clickCount:1});
    }
    await sleep(170);
  };
  const click=async sel=>press(await wait(`(()=>{const el=$('${sel}'); if (!el || el.disabled) return;
    el.scrollIntoView({block:'nearest',inline:'nearest'});
    const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
    return r.width && r.height && el.contains(document.elementFromPoint(x,y)) && {x,y}})()`));
  const tap=key=>click('[data-k="'+key+'"]');
  const useMeshes=!mobile || w===390;
  const pick=async id=>{
    if (!useMeshes) return tap('pin-'+id);
    const point=await wait(`(${meshPoint})('${id}')`);
    await press(point);
    const touch=await read("window.lastFieldTap");
    assert.equal(touch?.id,id,'3D touch changed before contact '+JSON.stringify({id,point,touch}));
  };
  let sent=0;
  const check=async ()=>{
    assert.equal(await read('location.pathname'),'/live','left live play');
    assert.equal(await read("!!$('.confirm-back')"),false,'unexpected confirmation during field play');
    assert.equal(await read('f.orders.length'),sent,'selection or a stale command sent an order');
  };
  const frame=async id=>{
    await sleep(420);
    if (shots) writeFileSync(shots+'/field-'+id+'-'+w+'.jpg',await b.shot('jpeg',91));
    await check();
    const visible=await read("[...document.querySelectorAll('.voyage :is(.hf-hud,.hl-pin)')].map(x=>x.innerText).join(' ')");
    assert.doesNotMatch(visible,/\b(?:[012459]-\d+|slot\s*\d+)\b/i,id+' shows internal identifiers');
    const clipped=await read(`[...document.querySelectorAll('.voyage :is(.hl-pin,nav button,[data-k^=commit-],[data-k^=order-])')].filter(el=>{
      const r=el.getBoundingClientRect();
      return r.width && (r.right>innerWidth+1 || r.left< -1 || r.top< -1 || r.bottom>innerHeight+1);
    }).map(el=>el.dataset.k)`);
    assert.deepEqual(clipped,[],w+' '+id+' outside viewport: '+clipped.join(', '));
    const split=await read(`[...document.querySelectorAll('.voyage[data-field=unit] .hf-bar .hf-key>span:last-child')].filter(el=>{
      const t=el.firstChild;
      if (t?.nodeType!==3) return false;
      const r=document.createRange();
      return [...t.data.matchAll(/[A-Za-z]+/g)].some(m=>{
        r.setStart(t,m.index);r.setEnd(t,m.index+m[0].length);return r.getClientRects().length>1;
      });
    }).map(el=>el.textContent)`);
    assert.deepEqual(split,[],w+' '+id+' broke action names mid-word');
  };
  const verify=async (kind,name,expected)=>{
    await check();
    await tap('commit-'+kind);
    assert.equal(await read("!!$('.confirm-back')"),false,kind+' should take one tap');
    await wait('f.orders.length>='+String(++sent));
    await check();
    const job=await read('f.orders.at(-1)');
    assert.equal(job.account,0);
    assert.equal(job.playerId,'1-340');
    assert.equal(job.review.kind,'operation');
    assert.equal(job.review.order.kind,kind);
    assert.equal(job.msgs.length,1);
    assert.equal(job.msgs[0].typeUrl,'/structs.structs.Msg'+name);
    for (const [key,value] of Object.entries(expected)) assert.deepEqual(job.msgs[0].value[key],value,key);
    if (kind==='build' && expected.structTypeId===14) {
      await wait(`$('[data-k="pin-2-80:land:0"]')?.title.includes('Lasersword · Starting')`);
      assert.equal(await read("!!$('[data-k=commit-build]')"),false,'pad no longer accepts a second order');
      await frame('starting');
    } else if (kind==='build') {
      await wait("!!$('[data-k=cover-orders]') && !$('[data-k=commit-build]')");
      await frame('escort-starting');
    }
    await patch('f.clear()');
    await sleep(450);
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await b.send('Page.navigate',{url:site.base+'/command'});
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); window.__structs.navigate('/live')`);
    await wait("!!$('.voyage[data-mode=command] [data-k=tab-home]')");
    await b.evaluate(`document.addEventListener('pointerdown',e=>{
      const {world,field}=window.__structs.screens().live;
      window.lastFieldTap={x:e.clientX,y:e.clientY,id:world.pick(e.clientX,e.clientY),
        on:e.target.className,mode:field?.phase};
    },true)`);
    if (!mobile) await b.evaluate("window.__structs.engine.setQuality('high')");
    await tap('tab-home');
    await wait(`!!$('[data-k="pin-2-80:land:0"]')`);
    await frame('planet');
    await pick('2-80:land:0');
    await wait("!!$('[data-k=plan-14]')");
    await frame('choices');
    await tap('plan-14');
    await frame('preview');
    if (!mobile) {
      const optics=await read(`(()=>{const e=window.__structs.engine, s=window.__structs.screens().live;
        return {software:e.soft,compact:e.compact,msaa:e.sceneTarget.samples,focus:s.focalDepth,
          lens:e.sceneTarget.resolveDepthBuffer && e.focusPass?.uniforms.uRadius.value>0,
          mirror:s.world.bay.mirror?.sea.material.uniforms.reflectionGain.value===1}})()`);
      console.log('Preview optics',optics);
      assert.ok(optics.focus>0);
      if (!optics.compact) assert.ok(optics.lens,'the selection should focus the lens');
      if (!optics.software && optics.msaa) assert.ok(optics.mirror,'the water should have a reflection map');
    }
    await tap('field-back');
    await wait("!!$('[data-k=plan-14]') && !$('[data-k=commit-build]')");
    await check();
    await tap('plan-14');
    await verify('build','StructBuildInitiate',{playerId:'1-340',structTypeId:14,operatingAmbit:'land',slot:0});

    await tap('tab-fleet');
    await wait("!!$('[data-k=pin-5-4]')");
    await frame('fleet');
    await pick('5-4');
    await frame('escort');
    await tap('order-guard');
    await frame('guard');
    await pick('5-1');
    await frame('guarded');
    if (w===1360) {
      await patch("for(const i of [5,6,8]) f.unit(i,{ambit:i===8?'land':'air',slot:i===8?0:i-4,online:true,status:7})");
      await wait("!!$('[data-k=field-next]') && !!$('[data-k=commit-defend]')");
      await tap('field-next');
      await wait("!$('[data-k=pin-5-1]') && !$('[data-k=commit-defend]')");
      await tap('field-prev');
      await wait("!!$('[data-k=pin-5-1]') && !$('[data-k=commit-defend]')");
      await patch("for(const i of [5,6,8]) {const g=f.p.structs.get('5-'+i);f.p.fleet[g.ambit][g.slot]='';f.p.structs.delete(g.id)}");
      await wait("!$('[data-k=field-next]')");
      await pick('5-1');
      await wait("!!$('[data-k=commit-defend]')");
    }
    assert.match(await read("$('.hf-info').textContent"),/Can intercept in Space.*Can counter shots from Space, Air/);
    await verify('defend','StructDefenseSet',{defenderStructId:'5-4',protectedStructId:'5-1'});

    await patch("f.p.structs.get('5-1').defenders=['5-4'];f.p.structs.get('5-4').protectedStructIndex=1");
    await wait("!!$('[data-k=pin-5-1]')");
    await pick('5-1');
    await tap('order-move');
    await wait(`!!$('[data-k="pin-9-123:air:command"]')`);
    const air=id=>read("window.__structs.screens().live.world.pool.get('"+id+"')?.air");
    for (const layer of ['water','land']) {
      const id='9-123:'+layer+':command';
      // Wait for the open pad to actually become a projected hull. A
      // fixed delay could sample the empty layer before the next frame.
      await pick(id);
      await wait(`!!$('[data-k=commit-move]') && window.__structs.screens().live.world.pool.has('${id}')`);
      await frame('move-'+layer);
      assert.equal(await air(id),false,'grounded preview must have no jets');
      assert.equal(await air('5-1'),true,'the real ship has not moved');
      assert.match(await read("$('.hf-info').textContent"),/Interceptors 1 → 0/);
      assert.equal(await read("$('[data-k=pin-5-1]').dataset.ambit"),'space');
    }
    await pick('9-123:air:command');
    await wait("window.__structs.screens().live.world.pool.has('9-123:air:command')");
    await frame('move');
    assert.equal(await air('9-123:air:command'),true);
    await verify('move','StructMove',{structId:'5-1',locationType:'fleet',ambit:'air',slot:0});

    const target=async (lock=true)=>{
      await tap('tab-fleet');
      await wait("!!$('[data-k=pin-5-1]')");
      await sleep(420);
      await pick('5-1');
      await tap('order-attack');
      await wait("!!$('[data-k=pin-5-90]')");
      await sleep(420);
      if (!lock) return;
      await pick('5-90');
      await wait("!!$('[data-k=commit-fire]')");
    };
    if (w===1360) {
      // Four identical escorts and a flagship require two pages. No
      // single shot may remain armed for a ship outside the camera.
      await patch(`const lead=f.foes.get('5-90'), fleet=window.__structs.store.fleets.get(lead.locationId);
        f.touch();
        window.__structs.store.players.get(lead.owner).name=lead.owner;
        for (let i=0;i<4;i++) {
          const id='5-'+(91+i);
          fleet.space[i]=id;
          f.foes.set(id,{...lead,id,typeId:4,slot:i,health:3});
        }`);
      await target();
      await wait("!!$('[data-k=field-next]')");
      assert.equal(await read("$('[data-k=pin-5-90] span').textContent"),'Spearpoint','ID-only pilot falls back to hull');
      assert.match(await read("$('[data-k=pin-5-91]').textContent"),/Skylight A/);
      await tap('field-next');
      await wait("!$('[data-k=pin-5-90]') && !$('[data-k=commit-fire]')");
      assert.match(await read("$('[data-k=pin-5-94]').textContent"),/Skylight D/);
      await tap('pin-5-94');
      await wait("!!$('[data-k=commit-fire]') && $('.hf-info h2').textContent.includes('Skylight D')");
      await tap('field-prev');
      await wait("!!$('[data-k=pin-5-90]') && !$('[data-k=commit-fire]')");
      await check();
      await tap('tab-home');
      await patch(`const lead=f.foes.get('5-90'), fleet=window.__structs.store.fleets.get(lead.locationId);
        f.touch();
        window.__structs.store.players.get(lead.owner).name='Lyra';
        fleet.space.fill('');
        for(let i=0;i<4;i++) f.foes.delete('5-'+(91+i))`);
    }
    // One guard beside the flagship and another below the surface.
    // Shield, direction and captions should still work without color,
    // including on touch where the player gets no hover preview.
    const lines=()=>read(`(()=>{
      const board=window.__structs.screens().live.world.board;
      const {drawRange,attributes:{position,color}}=board.shields.geometry;
      let replies=0;
      for (let i=0;i<drawRange.count;i++) if (color.getX(i)>color.getY(i)*3)
        replies++;
      return {replies,shields:board.slots.filter(s=>s.frame && s.icon.material.uniforms.cover.value).map(s=>s.piece.id),
        finite:drawRange.count<=position.count && position.array.slice(0,drawRange.count*3).every(Number.isFinite)};
    })()`);
    await patch(`const lead=f.foes.get('5-90'), fleet=window.__structs.store.fleets.get(lead.locationId);
      fleet.space[0]='5-91';fleet.water[0]='5-92';
      for (const [id,typeId,ambit] of [['5-91',4,'space'],['5-92',13,'water']])
        f.foes.set(id,{...lead,id,typeId,ambit,defenders:[],protectedStructIndex:90,health:3});
      lead.defenders=['5-91','5-92'];`);
    await target(false);
    assert.equal(await read("!!$('[data-k=commit-fire]')"),false);
    assert.match(await read("$('.hf-info p').textContent"),/Shields mark cover.*Arrows warn of counterfire/);
    assert.match(await read("$('[data-k=pin-5-90]').getAttribute('aria-label')"),/Skylight may intercept.*Spearpoint, Skylight, Leviathan may counter/);
    assert.match(await read("$('[data-k=pin-5-91]').title"),/Skylight falls, Spearpoint loses cover/);
    await tap('pin-5-90');
    await wait("$('.hf-info p').textContent.includes('1 can intercept · 3 can counter')");
    if (mobile) await b.send('Emulation.setEmulatedVisionDeficiency',{type:'achromatopsia'});
    await frame('crossfire');
    if (mobile) await b.send('Emulation.setEmulatedVisionDeficiency',{type:'none'});
    const flag=await lines();
    assert.match(await read("$('[data-k=pin-5-92][data-state=blocked]').textContent"),/Water Counter/);
    assert.ok(await read(`(()=>{
      const el=$('[data-k=pin-5-92]'),box=el.getBoundingClientRect(),text=el.querySelector('b').getBoundingClientRect();
      return text.left>=box.left && text.right<=box.right;
    })()`),'the Water counter warning must fit inside its pin');
    assert.deepEqual(flag.shields,['5-90']);
    assert.ok(flag.finite && flag.replies>0);
    await tap('pin-5-91');
    await wait("$('.hf-info p').textContent.includes('Spearpoint loses cover')");
    await frame('last-interceptor');
    const guard=await lines();
    assert.match(await read("$('[data-k=pin-5-92][data-state=blocked]').textContent"),/Water Out/);
    assert.ok(guard.replies>0 && guard.replies*3===flag.replies,'only Skylight can return fire at its own attacker');
    await tap('tab-home');
    await patch(`const lead=f.foes.get('5-90'), fleet=window.__structs.store.fleets.get(lead.locationId);
      lead.defenders=[];fleet.space[0]='';fleet.water[0]='';f.foes.delete('5-91');f.foes.delete('5-92')`);
    await target();
    await frame('attack');
    assert.equal(await read("$('[data-k=pin-5-90] span').textContent"),'Lyra');
    assert.match(await read("$('.hf-info h2').textContent"),/Lyra’s Spearpoint/);
    assert.match(await read("$('.hf-info p').textContent"),/No interceptors · 1 can counter/);
    assert.match(await read("$('[data-k=pin-5-1]').textContent"),/Your ship/);
    const power=async(value,n)=>{
      const held=await read(`(()=>{
        const x=window.__structs,field=x.screens().live.field;
        f.visitorSupply='${value}';
        const tx={height:f.p.readHeight,hash:'${'e'+n}'.repeat(32),time:Date.now(),
          events:[{type:'EventGrid',data:{gridRecord:{attributeId:'6-4-509',value:f.visitorSupply}}}]};
        for (const receive of [...x.live.txL]) receive(tx);
        return field.targets.length;
      })()`);
      assert.equal(held,0,'visitor readiness changes retire aim before the next frame');
      await wait("!$('[data-k=commit-fire]') && !!$('[data-k=pin-5-90]') && !window.__structs.screens().live.field.reader.loading");
      await tap('pin-5-90');
      await wait("!!$('[data-k=commit-fire]')");
    };
    await power('0',1);
    assert.match(await read("$('.hf-info p').textContent"),/No power to respond/);
    assert.deepEqual(await lines(),{replies:0,shields:[],finite:true});
    await power('175000',2);
    assert.match(await read("$('.hf-info p').textContent"),/No interceptors · 1 can counter/);
    assert.equal((await lines()).replies,guard.replies,'only the flagship remains when power returns');
    await verify('fire','StructAttack',{operatingStructId:'5-1',targetStructId:['5-90'],weaponSystem:'primaryWeapon'});

    // Change the remote hull without telling the HUD. The fresh scan on Fire
    // must reject the old lock. An occupied pad must never relocate a build.
    await tap('tab-home');
    await target();
    await read("f.foes.get('5-90').health--");
    await tap('commit-fire');
    await wait("!window.__structs.screens().live.pending && !$('[data-k=commit-fire]') && !!$('[data-k=pin-5-90]')");
    await check();
    await tap('tab-home');
    await tap('pin-2-80:land:0');
    await tap('plan-14');
    await wait("!!$('[data-k=commit-build]:enabled')");
    await patch("f.unit(18,{ambit:'land',slot:0,status:3,materialized:true})");
    await wait("!$('[data-k=commit-build]:enabled')");
    await frame('occupied');
    assert.equal(sent,4);
    // A new miner has no guard. Borrow the flagship's escort or build one
    // on the right layer. The guard order must stay a separate decision.
    await patch(`f.home(false);
      f.unit(14,{ambit:'land',slot:1,status:3,materialized:true});
      f.p.structs.get('5-4').protectedStructIndex=1;
      f.day(14,0,{attempt:'1',online:false,solvedToday:false,underRaid:false,hasOre:true,job:null,activationBlocker:'',submissionBlocker:'inactive'});
      f.p.day.day='8'`);
    await wait("!!$('[data-k=pin-5-14]')");
    if (w===1360 || w===390) {
      // A visitor withdraws while targeted. A hull-less fleet can still
      // hold orbit, and the rig's all-clear can trail the visitor queue.
      await patch("f.p.steps.get('5-14').underRaid=true;f.home()");
      await pick('5-14');
      // New visitors cannot undo a credit, but they can still steal ore.
      // Defense belongs to the home reading, even when a rig read fails.
      await patch("Object.assign(f.p.steps.get('5-14'),{solvedToday:true,activationBlocker:'solved_today',progress:1,nextStep:2})");
      await wait("$('.hf-info').textContent.includes('1/3 done') && !!$('[data-k=rig-defend]') && !$('[data-k^=start-held-]')");
      assert.doesNotMatch(await read("$('.hf-info').textContent"),/local|UTC/,'keep the immediate threat legible');
      await frame('mine-secured');
      await patch("f.p.retainedSteps=new Set(['5-14'])");
      await wait("$('.hf-info').textContent.includes('Checking shift') && !!$('[data-k=rig-defend]')");
      await patch("f.home(false);$('[data-k=rig-defend]').click()");
      await wait("!$('[data-k=rig-defend]') && !!$('.voyage[data-field=unit]')");
      await patch("f.p.retainedSteps.clear();Object.assign(f.p.steps.get('5-14'),{solvedToday:false,activationBlocker:'',progress:0,nextStep:1});f.home()");
      await wait("!!$('[data-k=rig-defend]') && !$('[data-k=rig-recall]')");
      await wait("!!$('[data-k=start-held-9-506]') && !$('[data-k=order-step]')");
      assert.match(await read("$('.hf-info').textContent"),/clear orbit for credit.*500 W to run/i);
      await frame('mine-held');
      await tap('rig-defend');
      await wait("!!$('[data-k=pin-5-90]') && !$('[data-k=commit-fire]')");
      await tap('pin-5-90');
      await wait("!!$('[data-k=commit-fire]')");
      await patch('f.home(false)');
      const held="$('.hf-info h2')?.textContent==='Shift still held' && !$('[data-k=commit-fire]') && !$('[data-k=field-rig]')";
      await wait(held);
      await patch("window.__structs.store.fleets.get('9-506').commandStruct='';f.home()");
      await wait("$('.hf-info h2')?.textContent==='Fleet still in orbit' && !$('[data-k=field-raid]')");
      await frame('orbit-held');
      await patch("window.__structs.store.fleets.get('9-506').commandStruct='5-90';f.home(false)");
      await wait(held);
      await patch("f.p.steps.get('5-14').underRaid=false");
      await wait("!!$('[data-k=field-rig]') && $('.hf-info h2')?.textContent==='Orbit clear'");
      await frame('orbit-clear');
      // Change the attempt between paint and click. The old link must
      // never open a replacement or start the next shift.
      await patch("f.p.steps.get('5-14').attempt='2';$('[data-k=field-rig]').click()");
      await wait("!!$('.voyage[data-field=attack]') && !$('[data-k=field-rig]')");
      await patch("f.p.steps.get('5-14').attempt='1'");
      await tap('field-rig');
      await wait("!!$('[data-k=order-cover]') && $('.hf-info h2').textContent.includes('Lasersword')");
      await check();
    } else await pick('5-14');
    await frame('mine');
    await tap('order-cover');
    await wait("!!$('[data-k=cover-build]')");
    assert.ok(await read("!!$('[data-k=cover-yard]')"),'An exposed mine can compare ready stock against building');
    await pick('5-4');
    await frame('borrow');
    assert.match(await read("$('.hf-info').innerText"),/Cannot intercept.*Leaves Spearpoint exposed\. Last interceptor/);
    assert.match(await read("$('[data-k=pin-5-1]').textContent"),/At risk/);
    assert.match(await read("$('[data-k=pin-5-4]').textContent"),/Last guard/);
    if (w===390 || w===1360) {
      // A new guard changes the consequences of borrowing the old one.
      // It must never be possible to commit the earlier selection.
      await patch(`f.unit(3,{ambit:'space',slot:1,materialized:true,status:7,online:true,protectedStructIndex:1});
        f.p.structs.get('5-1').defenders.push('5-3')`);
      await wait("!$('[data-k=commit-defend]')");
      await pick('5-4');
      await wait("$('.hf-info')?.innerText.includes('Leaves Spearpoint with 1 interceptor')");
      await frame('spare');
      assert.doesNotMatch(await read("$('[data-k=pin-5-1]').textContent"),/At risk/);
      await patch("Object.assign(f.p.structs.get('5-3'),{status:3,online:false})");
      await wait("!$('[data-k=commit-defend]')");
      await check();
      await tap('tab-fleet');
      await pick('5-4');
      await tap('order-guard');
      await wait("!!$('[data-k=commit-clear]') && $('.hf-info').innerText.includes('Last interceptor')");
      await frame('stand-down');
      assert.match(await read("$('[data-k=pin-5-4]').textContent"),/Last guard/);
      await pick('5-14');
      await wait("!!$('[data-k=commit-defend]') && $('.hf-info').innerText.includes('Last interceptor')");
      await patch("Object.assign(f.p.structs.get('5-3'),{status:7,online:true})");
      await wait("!$('[data-k=commit-defend]') && $('.hf-info').innerText.includes('1 interceptor')");
      await check();
      await tap('tab-home');
      await pick('5-14');
      await tap('order-cover');
    } else await tap('field-back');
    await tap('cover-build');
    await wait("!!$('[data-k=pin-escort-8]')");
    await pick('escort-8');
    await frame('escort-build');
    assert.match(await read("$('.hf-info p').textContent"),/No counterfire/);
    await tap('cover-drill');
    await wait("!!$('[data-k=pin-drill-10]')");
    await frame('drill');
    if (w===1360) {
      const at=k=>wait(`document.activeElement.dataset.k==='${k}'`);
      await at('drill-air');
      await b.evaluate(PAD_STUB+';window.dispatchEvent(new Event("gamepadconnected"))');
      await padPress(b,'LEFT');
      await wait("$('.hf-info').textContent.includes('Longshot vs Rolling Thunder')");
      await padPress(b,'R');
      await padPress(b,'R');
      await at('drill-water');
      await padPress(b,'DOWN');
      await at('drill-land');
      await wait("$('.hf-info').textContent.includes('Longshot vs Breakaway')");
      for (const key of ['ArrowRight','ArrowUp']) {
        for (const type of ['keyDown','keyUp']) await b.send('Input.dispatchKeyEvent',{type,key,code:key});
      }
      await at('drill-air');
      await wait("$('.hf-info').textContent.includes('Archer vs Rolling Thunder')");
      await padPress(b,'B');
      await at('cover-drill');
      await padPress(b,'A');
      await at('drill-air');
      await check();
    }
    await pick('drill-10');
    await wait("$('.hf-info').textContent.includes('Longshot vs Rolling Thunder')");
    assert.match(await read("$('.hf-info p').textContent"),/Can intercept and fire back/);
    await frame('drill-counter');
    for (const a of ['land','water','space','air']) {
      await tap('drill-'+a);
      await wait(`$('[data-k=drill-${a}]')?.getAttribute('aria-pressed')==='true'`);
      assert.equal(await read("!!$('[data-k^=commit-]')"),false);
      assert.equal(await read("$('.hf-info').textContent.includes('fire back')"),['space','air'].includes(a));
      await check();
    }
    await tap('field-back');
    await wait("!!$('[data-k=commit-build]:enabled')");
    assert.match(await read("$('.hf-info').textContent"),/Archer/);
    await verify('build','StructBuildInitiate',{playerId:'1-340',structTypeId:8,operatingAmbit:'land',slot:0});
    await patch("f.unit(8,{ambit:'land',slot:0,status:1,materialized:true,built:false,blockStartBuild:995})");
    await wait("!!$('[data-k=pin-5-8]')");
    await pick('5-8');
    await frame('escort-building');
    assert.match(await read("$('.hf-info h2').textContent"),/under construction/);
    if (!mobile) {
      await patch("Object.assign(f.p.structs.get('5-8'),{built:true,status:3})");
      await wait("!$('[data-k=cover-orders]')");
      await pick('5-8');
      await frame('escort-offline');
      await verify('on','StructActivate',{structId:'5-8'});
    }
    await patch("Object.assign(f.p.structs.get('5-8'),{built:true,online:true,status:7})");
    await wait("$('[data-k=pin-5-8]')?.textContent.includes('Intercept')");
    await check();
    assert.equal(await read("!!$('[data-k=commit-defend]')"),false,'a new hull cannot inherit a pending tap');
    await pick('5-8');
    await frame('assign');
    assert.match(await read("$('.hf-info').textContent"),/Can intercept in Land/);
    const aim=await read("(()=>{const {frames,intercept}=window.__structs.screens().live.world.board.link();return {intercept,frames:frames.map(({id,side})=>({id,side}))}})()");
    assert.equal(aim.intercept,true);
    assert.equal(aim.frames.find(s=>s.side==='ally').id,'5-14','shield appears on the mine');
    await verify('defend','StructDefenseSet',{defenderStructId:'5-8',protectedStructId:'5-14'});
    await patch("f.p.structs.get('5-14').defenders=['5-8'];f.p.structs.get('5-8').protectedStructIndex=14");
    await wait("!!$('[data-k=cover-done]')");
    await frame('covered');
    assert.equal(await read("!!$('[data-k=cover-yard]')"),false,'A healthy posted guard needs no replacement prompt');
    assert.match(await read("$('.hf-info').textContent"),/Archer can intercept in Land/);
    if (w===1360) {
      // Grid events can change owner readiness without changing either hull or readAt.
      await read(`(()=>{const p=f.p; f.savedLoad=p.load;
        f.patchLoad=value=>window.__structs.empire.applyGrass({kind:'grid',objectId:p.playerId,category:'load',
          data:{value_p:String(value),value_old_p:String(p.load)}});
        f.patchLoad(p.capacity+p.connectionCapacity-p.structsLoad+1n)})()`);
      await wait("$('.hf-info h2')?.textContent==='Grid offline'");
      assert.match(await read("$('[data-k=pin-5-8]').textContent"),/Assigned/);
      assert.doesNotMatch(await read("$('[data-k=pin-5-14]').textContent"),/Covered/);
      assert.equal(await read("window.__structs.screens().live.world.board.link().intercept"),false);
      await tap('cover-done');
      await wait("$('.hf-info p')?.textContent.includes('Grid offline')");
      assert.doesNotMatch(await read("$('.hf-info p').textContent"),/1 interceptor/);
      await tap('order-cover');
      await wait("$('.hf-info h2')?.textContent==='Grid offline'");
      await read("(()=>{f.p.readAt=Date.now()-70000;window.__structs.empire.emit()})()");
      await wait("$('.hf-info h2')?.textContent==='Checking guards'");
      assert.doesNotMatch(await read("$('.hf-info').textContent"),/Restore power|intercept/);
      // Exact capacity is still powered. The existing post resumes without another order.
      await patch("f.patchLoad(f.p.load-1n)");
      await wait("$('.hf-info')?.textContent.includes('Archer can intercept in Land')");
      await check();
      await patch("f.patchLoad(f.savedLoad)");
      await patch("f.p.structs.get('5-8').protectedStructIndex=1");
      await wait("!!$('[data-k=cover-yard]') && !$('[data-k=pin-5-8]')");
      assert.match(await read("$('[data-k=pin-5-14]').innerText"),/Exposed/i);
      await patch("f.p.structs.get('5-8').protectedStructIndex=14");
      await wait("!!$('[data-k=cover-done]') && !$('[data-k=cover-yard]')");
    }
    await tap('cover-done');
    await wait("!!$('[data-k=order-cover]')");
    assert.match(await read("$('.hf-info h2').textContent"),/Lasersword/);
    assert.match(await read("$('.hf-info p').textContent"),/1 interceptor/);
    await wait("!!$('[data-k=order-step]')");
    await frame('back-to-mine');
    await patch("Object.assign(f.p.structs.get('5-8'),{health:0,destroyed:true,status:39})");
    await wait("$('.hf-info p').textContent.includes('No interceptors')");
    await tap('order-cover');
    await wait("!!$('[data-k=cover-build]') && !$('[data-k=pin-5-8]')");
    await frame('lost-guard');
    assert.ok(await read("!!$('[data-k=cover-yard]')"),'Losing the escort brings the comparison back');
    assert.match(await read("$('[data-k=pin-5-14]').textContent"),/Exposed/);
    await tap('cover-build');
    await pick('escort-8');
    await wait("!!$('[data-k=commit-build]:enabled')");
    await tap('cover-drill');
    await wait("!!$('[data-k=pin-drill-10]')");
    await patch("f.unit(10,{ambit:'land',slot:1,status:3,materialized:true})");
    await wait("!$('[data-k=pin-drill-10]') && !$('.confirm-back')");
    await wait("!$('[data-k=commit-build]')");
    await frame('berth-changed');
    assert.equal(sent,mobile?6:7);
    assert.deepEqual(b.problems,[]);
    console.log(w+' × '+h+' · '+(useMeshes?'3D picking':'pin picking')+', build, guard, move, attack, cover, loss and changed berth passed');
  } catch(error) {
    if (shots) writeFileSync(shots+'/field-error-'+w+'.jpg',await b.shot('jpeg',91));
    console.error(w+' × '+h,await read('document.body.innerText.slice(-800)'),b.problems);
    throw error;
  } finally {await b.close();}
}

const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  const views=[[1360,820,false],[390,844,true],[844,390,true],[320,568,true]];
  for (const view of process.argv.includes('--repeat-touch')?Array(3).fill(views[1]):views) await run(site,...view);
} finally {await site.close();}
