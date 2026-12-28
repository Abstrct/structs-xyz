/* Run node scripts/studio/homeworld.mjs with Chrome. Set STUDIO_DIST=dist
 * to exercise an existing build or STUDIO_HOME_SHOTS to keep screenshots.
 * Keyless, synthetic reads. A confirmed order only enters an in-memory list. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline, setup, types } from './landfall.mjs';

Object.assign(process.env, { VITE_GRASS_URL:'off', VITE_LCD_URL:'https://fixture.invalid',
  VITE_RPC_URL:'https://fixture.invalid', VITE_RPC_WS_URL:'wss://fixture.invalid/websocket' });
const shots = process.env.STUDIO_HOME_SHOTS;
if (shots) mkdirSync(shots, { recursive:true });

// The return review needs fresh evidence. Keep the node's fleet position
// independent of the local empire, so it can move while the review is open.
function observing() {
  localStorage.setItem('structs.muted', '1');
  const fallback = window.fetch.bind(window);
  const home = window.homeTest = { position:'2-80', reads:[], writes:0 };
  window.fetch = async (request, init) => {
    if ((init?.method || request.method || 'GET') !== 'GET') {
      home.writes++;
      throw Error('Unexpected write');
    }
    const path = new URL(request.url || request, location.href).pathname;
    const p = window.fixture?.p;
    if (!p) return fallback(request, init);
    const reply = data => { home.reads.push(path); return Response.json(data); };
    if (path === '/structs/planet/2-44') return reply({ Planet:{ id:'2-44', owner:'1-74', status:'active' },
      planetAttributes:{ planetaryShield:'25', defensiveCannonQuantity:'0' } });
    if (path === '/structs/player/1-74') return reply({ Player:{ id:'1-74', name:'Ion', guildId:'0-9', planetId:'2-44', fleetId:'9-74' },
      gridAttributes:{ ore:'5' } });
    if (path === '/structs/fleet/9-74') return reply({ Fleet:{ id:'9-74', owner:'1-74', status:'away', locationId:'2-96' } });
    if (path === '/structs/player/1-340') return reply({
      Player:{ id:p.playerId, planetId:p.planetId, fleetId:p.fleetId, guildId:p.guildId, primaryAddress:p.address },
      gridAttributes:{ ore:String(p.ore), capacity:String(p.capacity), structsLoad:String(p.structsLoad), load:'0' },
    });
    if (path === '/structs/fleet/9-123') return reply({ Fleet:{ ...p.fleet, locationId:home.position } });
    if (path === '/structs/planet/2-80') {
      if (home.delay) await new Promise(resolve => { home.release = resolve; });
      return reply(p.planet);
    }
    if (path === '/structs/struct/5-1') return reply({
      Struct:{ id:'5-1', type:'1', owner:p.playerId, locationId:p.fleetId, locationType:'fleet', operatingAmbit:'space' },
      structAttributes:{ status:'7', isBuilt:true, isOnline:true, health:'6' },
    });
    return fallback(request, init);
  };
}

async function run(base, view) {
  const b = await openBrowser(view, { siteBase:base, reducedMotion:view.mobile,
    init:'(' + offline + ')();(' + observing + ')();',
    flags:['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
  });
  const read = expr => b.evaluate(`(() => {
    const $ = s => document.querySelector(s), get = k => $('[data-k="' + k + '"]');
    const f = window.fixture, api = window.__structs, world = $('.hw-world'), lf = $('.lf');
    const home = api?.screens().command?.home;
    return (${expr});
  })()`);
  const wait = async (expr, timeout = 9000) => {
    for (let end = Date.now() + timeout; Date.now() < end; await sleep(50)) {
      assert.deepEqual(b.problems, []);
      const value = await read(expr);
      if (value) return value;
    }
    throw Error('Waiting for ' + expr + '\n' + await read('location.pathname + " · " + document.body.innerText.slice(0,800)'));
  };
  const patch = body => read(`(() => { const { p, unit, day, clear } = f; ${body}; f.paint(); })()`);
  const tap = async key => {
    const selector = JSON.stringify(key.startsWith('.') ? key : '[data-k="' + key + '"]');
    await wait(`$(${selector})?.offsetWidth && !$(${selector}).disabled`);
    await read(`$(${selector}).scrollIntoView({ block:'center', inline:'nearest', behavior:'instant' })`);
    await read('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
    const pt = await wait(`(() => {
      const el = $(${selector}), r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      return el.contains(document.elementFromPoint(x,y)) && { x, y };
    })()`);
    if (view.mobile) {
      await b.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[pt]});
      await b.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
    } else for (const type of ['mousePressed','mouseReleased'])
      await b.send('Input.dispatchMouseEvent', {type, ...pt, button:'left', clickCount:1});
  };
  const frame = async label => {
    await read('document.fonts.ready.then(() => true)');
    await wait("home?.last?.world === world && home.sky.image?.naturalWidth && home.models.subjects.size");
    await sleep(120);
    const { w, overflow, tiny } = await read(`(() => {
      const boxes = [lf, world, $('.lf-wrap'), $('.lf-hud'), $('.lf-stage'), $('.lf-brief'),
        $('.confirm-back .modal')].filter(el => el?.clientWidth);
      const controls = [...document.querySelectorAll('.lf button,.lf select,.confirm-back button')].filter(el => el.getClientRects().length);
      return { w:innerWidth, overflow:boxes.filter(el => el.scrollWidth > el.clientWidth + 1)
          .map(el => [el.className, el.scrollWidth - el.clientWidth]),
        tiny:controls.filter(el => el.offsetWidth < 40 || el.offsetHeight < 40)
          .map(el => [el.dataset.k || el.textContent,el.offsetWidth,el.offsetHeight]) };
    })()`);
    if (shots) writeFileSync(shots + '/home-' + label + '-' + w + '.jpg', await b.shot('jpeg',91));
    assert.deepEqual(overflow, [], w + ' horizontal overflow at ' + label);
    assert.deepEqual(tiny, [], w + ' small targets at ' + label);
  };
  const rotate = async (width, height) => {
    await b.send('Emulation.setDeviceMetricsOverride', { width, height, mobile:true, deviceScaleFactor:1 });
    await wait(`innerWidth === ${width} && innerHeight === ${height}`);
  };
  const key = async code => {
    for (const type of ['keyDown','keyUp']) {
      await b.send('Input.dispatchKeyEvent', { type, key:code, code,
        windowsVirtualKeyCode:{ Tab:9, Enter:13, Escape:27 }[code],
        text:code === 'Enter' && type === 'keyDown' ? '\r' : undefined });
    }
  };
  const station = async id => {
    await tap('track:' + id);
    await wait(`location.pathname.endsWith('/command/${id}') && get('track:${id}')?.getAttribute('aria-pressed') === 'true'`);
  };
  const noAccount = async () => {
    assert.deepEqual(await read('[api.wallet.state,api.wallet.accounts.length,api.empire.players.size,api.txq.jobs.length,homeTest.writes]'),
      ['empty',0,0,0,0], 'Practice must not create commanders or orders');
  };
  const subscriptions = () => read('[api.wallet.listeners.size,api.empire.listeners.size,api.txq.listeners.size,api.pow.listeners.size,api.live.blockL.size]');
  try {
    await b.send('Network.setBlockedURLs', { urls:['https://*','wss://*','ws://*'] });
    await b.send('Page.navigate', { url:base + '/command' });
    await wait("!$('#boot') && !!$('.lf-guest')", 30000);
    await frame('guest');
    await tap('hw-practice');
    await wait("location.pathname.endsWith('/command/practice') && world?.offsetWidth && !!get('drill-build')");
    await frame('practice');
    await tap('track:raid');
    await tap('drill-next');
    await wait("!!get('drill-build') && location.pathname.endsWith('/command/practice')");
    for (const action of ['build','mine','forge','refine','escort']) {
      await tap('drill-' + action);
      await noAccount();
    }
    await tap('hw-preview');
    await wait("!!get('drill-launch') && !!get('drill-switch')");
    await frame('practice-departure');
    await tap('drill-launch');
    await tap('drill-raid');
    await tap('drill-recall');
    await wait("!!get('drill-replay')");
    assert.match(await read('lf.textContent'), /Iona.*1 ore held · 1 alpha safe/);
    await frame('practice-complete');
    await noAccount();
    await tap('drill-replay');
    await wait("!!get('drill-build') && !get('drill-replay')");
    // Take the other route. A rushed pilot can stay and trade ore with
    // Vesper, or recall at once and preserve the original ore at home.
    await tap('drill-switch');
    await wait("get('drill-build').textContent.toLowerCase().includes('water') && home.last.pads[0].offshore");
    for (const action of ['build','mine','forge']) await tap('drill-' + action);
    await tap('drill-switch');
    await tap('drill-escort');
    await tap('hw-preview');
    await wait("!!get('drill-launch')");
    await tap('drill-switch');
    await wait("$('.lf h1').textContent.includes('Vesper')");
    await tap('drill-launch');
    await wait("!!get('drill-raid')");
    await frame('practice-choice');
    if (view.mobile) {
      await tap('drill-switch');
    } else {
      await tap('drill-raid');
      await wait("!!get('drill-recall')");
      assert.match(await read('lf.textContent'), /lost the one left at home/);
      await tap('drill-recall');
    }
    await wait("!!get('drill-replay')");
    assert.match(await read('lf.textContent'), view.mobile ? /turned back/ : /Raid complete at Vesper/);
    assert.match(await read('lf.textContent'), /1 ore held · 0 alpha safe/);
    await noAccount();
    assert.equal(await read("Object.keys(localStorage).some(k => k.startsWith('xyz.home.v1:'))"), false, 'Practice created a home observation');
    await read('history.back()');
    await wait("!!$('.lf-guest') && !!world && location.pathname.endsWith('/command')");

    await b.evaluate(`(${setup})(${JSON.stringify(types)})`);
    await wait("world?.offsetWidth && !$('.lf-guest')");
    await frame('landed');
    await patch(`
      p.ore = 7; p.readAt = Date.now(); p.readHeight++;
      unit(14,{ ambit:'water', slot:1 }); day(14,2,{solvedToday:true});
      unit(15,{ ambit:'land' }); day(15,5);
      unit(10,{ ambit:'land', online:true });
      unit(19,{ ambit:'land', slot:1, online:true });
    `);
    if (await read("!!get('hw-dismiss')")) await tap('hw-dismiss');
    await station('refine');
    await wait("!!get('on-5-15')");
    await frame('refinery');
    assert.ok(await read("home.last.pads[0].offshore && !home.last.pads[1].offshore"), 'The two sites lost their placement');
    assert.deepEqual(await read("[...lf.querySelectorAll('.lf-stat b')].filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.innerText)"), [], 'Clipped resource');
    await read(`(() => {
      const key = Object.keys(localStorage).find(k => k.startsWith('xyz.home.v1:') && k.endsWith(':1-340:2-80'));
      // The Watch pin is old and deliberately from a closed shield. Only
      // its planet ID should survive in the departure preview.
      const target = { planetId:'2-44', playerId:'1-74', guildId:'0-9', name:'Old report', ore:77, shield:0,
        idle:10, defence:'away', queued:false, command:'', layer:'', health:0, cannons:0, visitor:'',
        visitors:0, capacity:1, firstBlock:0, guards:0, hidden:false };
      localStorage.setItem(key.replace('xyz.home.v1:', 'xyz.watch.v1:').slice(0,-5),
        JSON.stringify({ sightings:[{ target, at:Date.now()-8e7, height:15 }], reports:[] }));
    })()`);
    await station('mine');
    await wait("$('.lf h1').textContent === 'Step secured'");
    const production=await read('JSON.stringify([...f.p.steps])');
    const returnFromDrill=async (id,station,expected=production)=>{
      const link=await read('api.live.state');
      await read('(api.live.state="live",api.live.lastBlockAt=f.p.readAt=Date.now())');
      await tap('.mastery [data-m=home]');
      await wait(`location.pathname.endsWith('/live/1-340/5-${id}') && api.screens().live?.focus==='5-${id}'`);
      assert.equal(await read('JSON.stringify([...f.p.steps])'), expected);
      assert.equal(await read('f.orders.length'), 0);
      // Continue the legacy controller checks from the original station.
      await read(`(api.live.state=${JSON.stringify(link)},api.navigate('/command/${station}'))`);
      await wait(`location.pathname.endsWith('/command/${station}') && get('mastery')?.offsetWidth`);
    };
    for (const [k,id,slug] of [['mine',14,'mine-blaster'],['refine',15,'machine-chemical-romance']]) {
      if(k==='refine') await station(k);
      await tap('mastery');
      await wait(`location.pathname.endsWith('/mastery/${slug}/5-${id}') && $('.mastery [data-m=daily]')?.offsetWidth`);
      assert.match(await read("$('.sm-id').innerText"), k==='mine'?/Water · Helion · Nova/i:/Land · Helion · Nova/i);
      assert.doesNotMatch(await read("$('.sm-id').innerText"), /\b\d+-\d+\b/);
      if(shots){
        await sleep(k==='mine'?3800:650);
        writeFileSync(shots+'/owned-'+k+'-'+view.w+'.jpg',await b.shot('jpeg',91));
      }
      if (k==='mine') {
        await tap('.mastery [data-m=daily]');
        await wait('api.screens().mastery?.flight?.mine?.tick>0');
        // Lock at the first clear frame of each row. Timing a real pointer
        // from a second process would make this sensitive to machine load.
        assert.equal(await read(`(() => {
          const flight=api.screens().mastery.flight, m=flight.mine;
          while(!m.done && m.shot!=='fire') flight.step({press:m.shot==='aim'&&m.segments[m.cursor].clear?1:0});
          for(let i=0;i<18;i++) flight.step({press:0});
          return m.cleanLocks;
        })()`),4);
        if (shots) writeFileSync(shots+'/strike-'+view.w+'.jpg',await b.shot('jpeg',91));
        await wait('api.screens().mastery.flight.mine.blasts===1');
        assert.equal(await read('api.screens().mastery.flight.mine.score'),100);
        await tap('.mastery [data-m=pause]');
        await tap('.mastery [data-m=leave]');
      }
      await returnFromDrill(id,k);
    }
    // A quiet day offers a drill on this exact rig. A step that changes
    // while the sheet is open must be reconsidered before following it.
    await tap('hw-brief');
    await wait("get('hw-lead-refine')?.textContent.includes('One step from alpha')");
    await patch("p.ore = 0; day(15,5,{activationBlocker:'no_ore'})");
    await tap('hw-lead-refine');
    await wait("get('hw-lead-mine')?.textContent.includes('Mine Blaster')");
    assert.match(await read("$('.hw-sheet [role=status]').textContent"), /colony changed/);
    await tap('hw-lead-mine');
    await wait("location.pathname.endsWith('/mastery/mine-blaster/5-14') && $('.mastery [data-m=home]')?.offsetWidth");
    await returnFromDrill(14,'mine',await read('JSON.stringify([...f.p.steps])'));
    await wait("get('track:mine')?.offsetWidth");
    assert.equal(await read('f.orders.length'), 0);
    await patch("p.ore = 7; day(15,5)");
    await station('depot');
    await wait("!!get('go:/economy/depot')");
    assert.equal(await read("get('track:depot').querySelector('small').textContent"), 'Build or trade');
    assert.deepEqual(await read("[...document.querySelectorAll('.lf-actions button')].map(b=>b.dataset.k)"),
      ['preview-3', 'go:/economy/depot/12-5-buy', 'go:/economy/depot/12-5-sell']);
    await frame('shipyard');
    if (view.mobile) {
      for (const [width,height] of [[320,568],[640,480],[390,844]]) {
        await rotate(width,height);
        await frame('shipyard');
        assert.equal(await read("get('preview-3').offsetTop"), await read("get('go:/economy/depot/12-5-sell').offsetTop"));
      }
    }
    await tap('preview-3');
    await wait("!!get('hull-design') && !!get('back')");
    await read("get('hull-design').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',cancelable:true,bubbles:true}))");
    await wait("get('hull-design')?.value==='4' && document.activeElement===get('hull-design')");
    assert.deepEqual(await read("[...get('hull-design').options].map(o=>Number(o.value))"), Array.from({length:12}, (_,i)=>i+2));
    await read("(() => { const s=get('hull-design'); s.value='9'; s.dispatchEvent(new Event('change')); })()");
    await wait("get('hull-design')?.value==='9' && $('.lf-stage h1').textContent==='Tank'");
    await wait("home.last.pads[2].type === 9 && get('build-9-123:land:1-9')?.offsetWidth");
    await frame('manufacture');
    await tap('back');
    await patch("p.guildId=''");
    await wait("!!get('preview-3') && !get('go:/economy/depot/12-5-buy') && !get('go:/economy/depot/12-5-sell')");
    await patch("p.guildId='0-5'");
    await patch("p.structs.get('5-10').online=false");
    await wait("get('on-5-10')?.offsetWidth && get('preview-3') && get('go:/economy/depot/12-5-sell')");
    await patch("p.structs.get('5-10').online=true");
    assert.equal(await read('f.orders.length'), 0, 'Leaving the yard preview enqueued a build');
    await station('raid');
    await frame('fleet');
    // The first scan starts the client's shared galaxy listener. Measure
    // teardown across two visits with that same service running.
    await tap('scout');
    await tap('.tg-head button:last-child');
    await wait("!$('.tg')");
    assert.equal(await read('f.orders.length'), 0);
    if (view.mobile) await tap('hw-preview');
    else {
      for (let i = 0; i < 30 && !await read("get('hw-preview') === document.activeElement"); i++) await key('Tab');
      assert.ok(await read("get('hw-preview') === document.activeElement"), 'Keyboard cannot reach preview');
      await key('Enter');
    }
    await wait("get('hw-preview')?.getAttribute('aria-pressed') === 'true'");
    await wait("get('hw-pin')?.textContent.includes('2-44')");
    assert.doesNotMatch(await read("lf.textContent"), /Old report|77 ore/);
    await frame('departure');
    const preview = await read('home.last.flight');
    assert.equal(preview, 'preview');
    assert.match(await read("$('.hw-message').textContent"), /7 stored ore/);
    assert.ok(await read("home.last.guards.some(s => s.type === 19)"), 'Planetary cannon moved with the fleet');
    assert.deepEqual(await read('[f.p.fleet.locationId,f.p.ore,f.orders.length]'), ['2-80',7,0]);
    await patch("p.name = 'W'.repeat(20); p.planet.Planet.name = '星'.repeat(78)");
    if (view.mobile) {
      for (const [width,height] of [[320,568],[844,390],[390,844]]) {
        await rotate(width,height);
        await frame('long');
      }
    } else await frame('long');
    await patch("p.name = 'Nova'; p.planet.Planet.name = 'Helion'");
    await read('window.firstWorld = world, window.firstModels = home.models, true');
    await tap('go:/watch');
    await wait("!!$('.gw') && !world && !firstWorld.isConnected && !home");
    assert.deepEqual(await read('[firstModels.subjects.size,firstModels.materials.size,!!firstModels.layer.parent]'),
      [0,0,false], 'Detached scene still owns models or materials');
    await read('delete window.firstWorld, delete window.firstModels');
    const outside = await subscriptions();
    // Only observations advance while Watch is open. The three changes have
    // no causal attribution. They should remain in the recap until dismissed.
    await read(`(() => {
      const { p } = f;
      p.ore = 6; p.alpha = 1000000n; p.readAt = Date.now(); p.readHeight++;
      Object.assign(p.planet.Planet, { locationListStart:'9-51', locationListCount:'1' });
    })()`);
    await read("history.back()");
    await wait("world?.offsetWidth && !!get('hw-preview')");
    assert.equal(await read("get('hw-preview').getAttribute('aria-pressed')"), 'false', 'Preview survived re-entry');
    assert.equal(await read("document.querySelectorAll('.hw-world').length"), 1);
    await wait("!!get('hw-dismiss')");
    const changes = await read('lf.textContent');
    for (const change of ['Visiting fleets · 0 → 1','Ore held · 7 → 6','Alpha +1'])
      assert.ok(changes.includes(change), 'Missing change ' + change + ': ' + changes);
    await frame('recap');
    await wait("home.models.subjects.get('contact0')?.data.contact === 'neutral'");
    assert.equal(await read('home.last.pads[1].progress'), 5/6);
    assert.equal(await read("$('.lf h1').textContent"), 'Visitors in orbit');
    await tap('hw-shift-home');
    await wait("!!get('hw-lead-orbit') && !!get('hw-lead-refine')");
    assert.equal(await read("$('.hw-story').dataset.k"), 'hw-lead-orbit');
    assert.match(await read("get('hw-lead-refine').textContent"), /One step from alpha/);
    for (const change of ['Visiting fleets · 0 → 1','Ore held · 7 → 6','Alpha +1'])
      assert.ok(await read("$('.hw-history').textContent.includes('" + change + "')"));
    const sheet = async () => {
      await sleep(500);
      const width = await read('innerWidth');
      if (shots) writeFileSync(shots + '/home-shift-' + width + '.jpg', await b.shot('jpeg',94));
      assert.ok(await read(`['.hw-sheet','.hw-stories'].every(x => $(x).scrollWidth <= $(x).clientWidth + 1) &&
        [...document.querySelectorAll('.hw-sheet button:not([hidden])')].every(x => x.offsetHeight >= 44)`));
    };
    await sheet();
    if (view.mobile) {
      for (const [width,height] of [[320,568],[844,390],[390,844]]) {
        await rotate(width,height);
        await sheet();
      }
    }
    await tap('hw-lead-refine');
    await wait("!$('.hw-sheet') && get('track:refine')?.getAttribute('aria-pressed') === 'true'");
    assert.equal(await read('f.orders.length'), 0, 'Choosing a station issued an order');
    await tap('track:raid');
    if (view.mobile) {
      await rotate(320,568);
      await frame('recap');
      await rotate(390,844);
    }
    await tap('hw-dismiss');
    await wait("!get('hw-dismiss')");

    // Open the most recent pin, scout it again and actually use the production
    // raid review. Only the queue and the network are simulated.
    await tap('hw-preview');
    await tap('hw-pin');
    await wait("$('.tg-world h2')?.textContent === 'Ion'");
    await tap('.tg-review');
    await wait("$('.confirm-back')?.innerText.includes('5 stored ore')");
    assert.match(await read("$('.confirm-back').innerText"), /6 of your stored ore/);
    assert.equal(await read('f.orders.length'), 0, 'Opening the launch review sent an order');
    await read('homeTest.reads.length = 0');
    await tap('.confirm-back .danger');
    await wait("f.orders.length && $('.lf h1')?.textContent === 'Under way' && home.last.world === world");
    assert.deepEqual(await read('f.orders.map(j => j.msgs[0])'), [
      { typeUrl:'/structs.structs.MsgFleetMove', value:{ fleetId:'9-123', destinationLocationId:'2-44' } },
    ]);
    assert.ok(await read("homeTest.reads.includes('/structs/planet/2-44') && homeTest.reads.includes('/structs/planet/2-80')"));
    assert.equal(await read("!!get('hw-preview') || !!get('hw-recall')"), false);
    assert.equal(await read('home.last.flight'), 'home', 'Departed before confirmation');
    await patch("clear(); f.orders.length = 0; homeTest.position = '2-44'; p.fleet.status = 'away'; p.fleet.locationId = '2-44'; p.readAt = Date.now(); p.readHeight++");
    await wait("!!get('hw-recall') && !get('hw-preview')");
    await frame('away');
    const review = async () => {
      await tap('hw-recall');
      await wait("!!$('.confirm-back .ghost:focus')");
      const text = await read("$('.confirm-back').innerText");
      assert.match(text, /give up its place in this raid/);
      assert.doesNotMatch(text, /approval|\d+-\d+/i);
    };
    await review();
    await frame('review');
    if (view.mobile) await tap('.confirm-back .ghost');
    else await key('Escape');
    await wait("!$('.confirm-back')");
    assert.equal(await read('f.orders.length'), 0, 'Cancel enqueued a move');

    await review();
    await read("Object.defineProperty(api.wallet,'activeIndex',{ value:1,configurable:true }), true");
    await tap('.confirm-back .danger');
    await wait("$('.toasts')?.textContent.includes('Unlock the same commander')");
    assert.equal(await read('f.orders.length'), 0, 'A different commander enqueued a move');
    await read('delete api.wallet.activeIndex');

    await review();
    await read("homeTest.reads.length = 0, homeTest.position = '2-45'");
    await tap('.confirm-back .danger');
    await wait("homeTest.reads.includes('/structs/fleet/9-123') && $('.toasts')?.textContent.includes('fleet moved')");
    assert.equal(await read('f.orders.length'), 0, 'A stale confirmation enqueued a move');
    await read("homeTest.position = '2-44'");
    await read("api.empire.refresh('1-340')");
    // Even the same commander opening the same screen later should not
    // revive an approval left behind with a slow network response.
    await review();
    await read('homeTest.delay = true');
    await tap('.confirm-back .danger');
    await wait("!!homeTest.release");
    await read("api.navigate('/watch')");
    await wait("!!$('.gw') && !world");
    assert.deepEqual(await subscriptions(), outside, 'Leaving Homeworld retained a subscription');
    await read('history.back()');
    await wait("world?.offsetWidth && !!get('hw-recall')");
    await read("homeTest.delay = false, homeTest.release()");
    await sleep(200);
    assert.equal(await read('f.orders.length'), 0, 'A previous screen enqueued a late order');
    await review();
    await read('homeTest.reads.length = 0');
    await tap('.confirm-back .danger');
    await wait('f.orders.length > 0');
    assert.deepEqual(await read("f.orders.map(j => j.msgs[0])"), [
      { typeUrl:'/structs.structs.MsgFleetMove', value:{ fleetId:'9-123', destinationLocationId:'2-80' } },
    ]);
    const reads = await read('homeTest.reads');
    for (const path of ['player/1-340','fleet/9-123','planet/2-80','struct/5-1'])
      assert.ok(reads.includes('/structs/' + path), 'Missing fresh review of ' + path);
    await patch("Object.assign(f.orders[0],{ status:'success', height:p.readHeight+1 })");
    assert.equal(await read("!!get('hw-recall') && !get('hw-recall').disabled"), false, 'Unreflected move could repeat');
    await patch("clear(); p.readHeight++; p.readAt = Date.now(); p.fleet.status = 'onStation'; p.fleet.locationId = p.planetId");
    await wait("!!get('hw-preview') && !get('hw-recall')");
    await frame('returned');
    assert.equal(await read("$('.lf h1').textContent"), 'Welcome home');
    // A direct practice link can also open while the player has a wallet.
    const real = () => read(`[f.p.ore,String(f.p.alpha),f.p.fleet.locationId,f.orders.length,
      ...Object.keys(localStorage).filter(k => k.startsWith('xyz.home.v1:')).map(k => localStorage.getItem(k))]`);
    await read("api.navigate('/command/practice')");
    await wait("!!get('drill-build')");
    const before = await real();
    await tap('drill-build');
    await tap('drill-mine');
    await wait("!!get('drill-forge')");
    assert.deepEqual(await real(), before, 'Practice changed a connected commander');
    await tap('go:/command');
    await wait("!!get('pilot') && !get('drill-forge')");
    assert.equal(await read('f.orders.length'), 1);
    assert.equal(await read('homeTest.writes'), 0);
    assert.deepEqual(b.problems, []);
    console.log(view.w, 'Homeworld · guest rehearsal, four stations, departure, return recap, long names, reviewed launch, recall cancel, stale review and one simulated return. No network writes.');
  } catch (error) {
    if (shots) writeFileSync(shots + '/home-failed-' + view.w + '.jpg', await b.shot('jpeg',91));
    throw error;
  } finally { await b.close(); }
}

const site = await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname), 'Local preview only');
  for (const view of [{ w:1440, h:900 },{ w:390, h:844, mobile:true }]) await run(site.base, view);
} finally { await site.close(); }
