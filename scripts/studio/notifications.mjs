/* Local Homeworld with a synthetic commander. Exercise the production notice
 * path without a signing key, network traffic or actual orders. Optionally
 * set STUDIO_DIST=dist or STUDIO_NOTICE_SHOTS=studio/reports/notices. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline, setup, types } from './landfall.mjs';

Object.assign(process.env, { VITE_GRASS_URL:'off', VITE_LCD_URL:'https://fixture.invalid',
  VITE_RPC_URL:'https://fixture.invalid', VITE_RPC_WS_URL:'wss://fixture.invalid/websocket' });
const shots = process.env.STUDIO_NOTICE_SHOTS;
if (shots) mkdirSync(shots, { recursive:true });

async function run(base, view) {
  const b = await openBrowser(view, {
    siteBase:base, reducedMotion:view.mobile,
    init:`(${offline})(); localStorage.setItem('structs.muted','1'); localStorage.setItem('structs.welcome.v1','1');`,
    flags:['--mute-audio', '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
  });
  const read = expr => b.evaluate(`(() => {
    const $ = s => document.querySelector(s), all = s => [...document.querySelectorAll(s)];
    const api = window.__structs, panel = $('.notice-back.modal-back'), bell = $('.tb-notices');
    const rows = all('.notice-row'), build = $('[data-k="preview-3"]');
    const action = rows.find(r => r.textContent.includes('Hostile fleet'))?.querySelector('button');
    return (${expr});
  })()`);
  const wait = async (expr, timeout = 9000) => {
    for (let end = Date.now()+timeout; Date.now()<end; await sleep(60)) {
      assert.deepEqual(b.problems, []);
      const hit = await read(expr);
      if (hit) return hit;
    }
    throw Error('Waiting for ' + expr + '\n' + await read('document.body.innerText.slice(0,900)'));
  };
  const settle = () => read('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
  const tap = async expr => {
    await wait(`(${expr})?.offsetWidth && !(${expr}).disabled`);
    await read(`(${expr}).scrollIntoView({ block:'nearest', inline:'nearest', behavior:'instant' })`);
    await settle();
    const point = await wait(`(() => {
      const el = ${expr}, r = el.getBoundingClientRect(), x = r.x+r.width/2, y = r.y+r.height/2;
      return el.contains(document.elementFromPoint(x,y)) && {x,y};
    })()`);
    if (view.mobile) {
      await b.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[point]});
      await b.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
    } else for (const type of ['mousePressed','mouseReleased'])
      await b.send('Input.dispatchMouseEvent', {type, ...point, button:'left', clickCount:1});
  };
  const frame = async name => {
    await settle();
    await wait("!panel || !panel.getAnimations().length");
    const { width, overflow, tiny } = await read(`(() => {
      const boxes = [document.documentElement, $('.topbar'), panel, $('.notice-panel'), $('.notice-list'), ...rows, $('.notice-urgent')]
        .filter(el => el?.clientWidth);
      const buttons = all('.tb-notices,.notice-back button,.notice-urgent button').filter(el => el.offsetWidth);
      return {width:innerWidth,
        overflow:boxes.filter(el => el.scrollWidth>el.clientWidth+1 || el.getBoundingClientRect().right>innerWidth+1)
          .map(el => [el.className,el.scrollWidth,el.clientWidth]),
        tiny:buttons.filter(el => Math.min(el.offsetWidth,el.offsetHeight)<${view.mobile ? 40 : 30})
          .map(el => [el.dataset.k || el.textContent,el.offsetWidth,el.offsetHeight])};
    })()`);
    if (shots) writeFileSync(join(shots,name+'-'+width+'.jpg'), await b.shot('jpeg',92));
    assert.deepEqual(overflow, [], width+' overflow at '+name);
    assert.deepEqual(tiny, [], width+' undersized controls at '+name);
  };
  try {
    await b.send('Network.setBlockedURLs', { urls:['https://*','wss://*','ws://*'] });
    await b.send('Page.navigate', { url:base+'/command/depot' });
    await wait("!$('#boot') && !!$('.lf-guest') && !!bell", 30000);
    await b.evaluate(`(${setup})(${JSON.stringify(types)})`);
    await wait("build?.offsetWidth && !$('.toast,.banner') && api.screens().command.home?.models.subjects.size");
    await read('document.fonts.ready.then(() => true)');
    await read(`(() => {
      build.focus({preventScroll:true});
      window.opened = 0;
      for(let i=0;i<24;i++) api.notify({source:'Intel', level:'ambient', key:'skirmish',
        text:'Fleet engagement in sector '+(i+1)});
      api.notify({source:'Intel', level:'ambient', text:'Starfighters intercepted near Kestrel'});
      api.notify({source:'Progress',level:'update',text:'Scout patrol complete · +25 XP'});
      api.notify({source:'Orders',level:'update',text:'Ore Extractor online at Helion'});
      api.notify({source:'Comms',level:'attention',text:'Mention in Guild Watch',action:{label:'Open chat',run:() => window.opened++}});
    })()`);
    await settle();
    assert.equal(await read("!!$('.toast,.banner,.notice-urgent:not(:empty),.notice-back')"), false, 'Background news interrupted play');
    assert.equal(await read("bell.dataset.state"), 'attention', 'Missed a direct mention');
    assert.equal(await read('document.activeElement===build'), true, 'Background news moved focus');
    await frame('shipyard');
    await read(`(() => {
      api.notify({source:'Defense',level:'urgent',text:'Helion under fire'});
      api.notify({source:'Defense',level:'urgent',text:'Hostile fleet in orbit at Helion',
        action:{label:'View planet',run:() => window.opened++}});
    })()`);
    await wait("$('.notice-urgent')?.textContent.includes('Hostile fleet')");
    await read("fixture.paint()");
    await wait("$('.lf-stats .notice-urgent')?.textContent.includes('Hostile fleet')");
    await frame('defense');
    assert.equal(await read("all('.notice-urgent').length"), 1, 'Defense alerts stacked');
    assert.deepEqual(await read(`(() => {
      const a = $('.notice-urgent').getBoundingClientRect();
      if (!a.height) return ['missing warning'];
      return all('.lf button,.topbar button').filter(button => {
        const b = button.getBoundingClientRect();
        return b.width && b.height && b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top;
      }).map(button => button.textContent);
    })()`), [], 'Defense warning covered a control');
    assert.equal(await read("getComputedStyle($('.notice-urgent')).pointerEvents"), 'none', 'Defense alert intercepted input');
    assert.equal(await read('document.activeElement===build'), true, 'Automatic alert moved focus');
    await tap('bell');
    await wait('!!panel && !!action');
    assert.equal(await read("bell.dataset.state"), '', 'Badge did not clear when the feed opened');
    assert.equal(await read("rows.filter(r => r.textContent.includes('Fleet engagement')).length"), 1, 'Repeated intel flooded the feed');
    assert.equal(await read("rows.some(r => r.textContent.includes('Scout patrol'))"), true, 'Delayed reward went missing');
    await frame('feed');
    if (view.mobile) {
      for (const [width,height] of [[320,568],[640,480],[390,844]]) {
        await b.send('Emulation.setDeviceMetricsOverride', {width,height,mobile:true,deviceScaleFactor:2});
        await wait(`innerWidth===${width} && innerHeight===${height} && !!panel`);
        await frame('feed');
        await tap("$('[data-k=notices-close]')");
        await wait('!panel');
        await tap('bell');
        await wait('!!panel && !!action');
      }
    }
    await read(`(() => {
      action.focus();
      window.reading = document.activeElement;
      api.notify({source:'Orders',level:'attention',text:'Review a failed order'});
      api.notify({source:'Defense',level:'urgent',text:'Nova under fire'});
    })()`);
    await settle();
    assert.equal(await read('document.activeElement===window.reading && window.reading===action'), true, 'New event displaced focused action');
    assert.equal(await read("panel.textContent.includes('Review a failed order')"), false, 'Feed changed while reading');
    assert.equal(await read("$('.notice-urgent').offsetHeight"), 0, 'Alert covered the feed');
    await tap("$('[data-k=notices-refresh]')");
    await wait("panel.textContent.includes('Review a failed order')");
    await tap("$('[data-k=notices-priority]')");
    await wait("!!action && rows.every(r => r.matches('.urgent,.attention'))");
    await frame('priority');
    await tap("$('[data-k=notices-all]')");
    await wait("rows.some(r => r.textContent.includes('Scout patrol'))");
    for (const type of ['keyDown','keyUp']) await b.send('Input.dispatchKeyEvent', {type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await wait('!panel && document.activeElement===bell');
    await tap('bell');
    await tap("$('[data-k=notices-quiet]')");
    await tap("$('[data-k=notices-close]')");
    await wait('!panel');
    await read("api.notify({source:'Defense',level:'urgent',text:'Raid detected at Helion'})");
    await settle();
    assert.equal(await read("!!$('.notice-urgent:not(:empty),.toast,.banner,.notice-back')"), false, 'Quiet mode interrupted play');
    assert.equal(await read('bell.dataset.state'), 'urgent', 'Quiet mode lost the urgency badge');
    await tap('bell');
    await wait("!!panel && rows.some(r => r.textContent.includes('Raid detected'))");
    await tap('action');
    await wait('window.opened===1');
    if (!await read('!!panel')) await tap('bell');
    await tap("$('[data-k=notices-clear]')");
    await wait('rows.length===0');
    assert.deepEqual(await read('[window.opened,fixture.orders.length,api.txq.jobs.length]'),[1,0,0]);
    assert.deepEqual(b.problems, []);
    console.log('Notifications · '+view.w+' · burst, single defense alert, focus, quiet, action, clear, no orders');
  } finally { await b.close(); }
}

const site = await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname), 'Local preview only');
  await run(site.base, {w:1440,h:900});
  await run(site.base, {w:390,h:844,mobile:true});
} finally { await site.close(); }
