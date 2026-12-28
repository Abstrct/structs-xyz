/* An isolated shift change. All game reads are fixtures, all writes fail. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { checkCrew } from './watchCrew.mjs';
import { checkLeads, checkRotation } from './watchLeads.mjs';
import { checkScout, scoutFixture } from './watchScout.mjs';
import { checkDrills, checkPatrol } from './watchDrills.mjs';

Object.assign(process.env, { VITE_GRASS_URL: 'off', VITE_LCD_URL: 'https://fixture.invalid',
  VITE_RPC_URL: 'https://fixture.invalid', VITE_RPC_WS_URL: 'wss://fixture.invalid/websocket' });
function offline() {
  const real = window.fetch.bind(window);
  window.fetch = async (r, opts) => {
    const url = new URL(r.url || r, location.href);
    if (location.origin === url.origin) return real(r, opts);
    if (url.pathname.endsWith('/structs/guild')) return Response.json({ Guild: [{ id: '0-5' }, { id: '0-3' }] });
    if (url.pathname.includes('/txs')) return Response.json({ tx_responses: [], total: '0' });
    return Response.json({});
  };
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.copied = t; } } });
}
const site = await serveSite();
const options = { siteBase: site.base, init: '(' + offline + ')();(' + scoutFixture + ')();',
  flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] };
let blueprintLink;
async function shift(view) {
  const b = await openBrowser(view, options);
  const read = expr => b.evaluate('(() => { const $ = s => document.querySelector(s); return (' + expr + ') })()');
  const wait = async (expr, timeout = 12000) => {
    for (const end = Date.now() + timeout; Date.now() < end; await sleep(75)) {
      const value = await read(expr);
      if (value) return value;
    }
    throw Error('Watch timeout ' + expr + '\n' + await read('document.body.innerText.slice(-750)'));
  };
  const shot = async name => {
    await sleep(240);
    if (process.env.STUDIO_WATCH_SHOTS) writeFileSync(process.env.STUDIO_WATCH_SHOTS + '/' + name + '-' + view.w + '.jpg', await b.shot('jpeg', 90));
    assert.equal(await read("$('.gw').scrollWidth <= $('.gw').clientWidth + 1"), true, 'horizontal spill on ' + name);
  };
  const tap = async selector => {
    const key = JSON.stringify(selector.startsWith('!') ? selector.slice(1) : '[data-k="gw-' + selector + '"]');
    await wait('!!$(' + key + ')');
    await read('$(' + key + ').scrollIntoView({block:"center",behavior:"instant"})');
    // Touch coordinates are resolved by Chrome's compositor. Wait for the
    // scrolled view to paint before selecting a point on the new frame.
    if (view.mobile) await read('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
    const point = await wait('(() => { const el=$(' + key + '), r=el.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2; return !el.disabled && el.contains(document.elementFromPoint(x,y)) && {x,y} })()');
    if (view.mobile) {
      await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      for (const type of ['mousePressed','mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    }
  };
  const go = p => read('__structs.navigate(' + JSON.stringify(p) + ')');
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    await b.send('Page.navigate', { url: site.base + '/watch' });
    await wait("!$('#boot') && !!$('.gw-post') && $('.gw-hero img').complete", 30000);
    await sleep(800);
    await shot('bridge');
    assert.equal(await read("document.querySelectorAll('.gw-bars i').length"), 24);
    await wait("$('.gw-training.scout')?.innerText.includes('flagship')");
    await read(`(() => {
      const key = 'xyz.watch.patrol.v1';
      window.setPatrol = roles => {
        if (roles.length) localStorage.setItem(key, JSON.stringify(Object.fromEntries(roles.map(role=>[role,Math.floor(Date.now()/86400000)]))));
        else localStorage.removeItem(key);
        dispatchEvent(new StorageEvent('storage',{key}));
      };
      setPatrol(['scout']);
    })()`);
    await wait("$('.gw-training.maker')?.textContent.includes('escort') && !!$('.gw-bottom a[href$=\"maker/patrol\"]')");
    await read("setPatrol(['scout','maker'])");
    await wait("$('.gw-training.captain')?.textContent.includes('final scan')");
    await read("setPatrol(['scout','maker','captain'])");
    await wait("$('.gw-training')?.textContent.includes('00:00 UTC')");
    await read("setPatrol([])");
    await wait("!!$('.gw-training.scout')");
    // A missing decorative image should leave the bridge fully navigable.
    await read("$('.gw-hero img').dispatchEvent(new Event('error'))");
    await shot('bridge-fallback');
    assert.equal(await read("!!$('.gw-hero img')"), false);
    await tap('!.gw-post.scout');
    await wait("!!$('.gw-intro')");
    await shot('first-shift');
    await tap('!.gw-intro a[href$=drill]');
    await wait("!!$('.watch-drill')");
    for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', { type, key:'Escape', code:'Escape' });
    await wait("!!$('.gw-intro')");
    assert.ok(await read("location.pathname.endsWith('/watch/scout')"));
    assert.equal(await read('scoutWorld.reads'),0,'practice invoked a planet read');
    await checkScout(b);
    await shot('scout');
    await tap('save-scout');
    await tap('copy');
    const url = await wait('window.copied');
    assert.ok(url.startsWith(site.base + '/watch/report#brief='));
    await read("(() => { window.watchNow=Date.now; Date.now=()=>watchNow()-91000 })()");
    await tap('sentry');
    await wait("$('.gw-sentry').classList.contains('watching')");
    // Advance only the poller's observed time. The real LCD stub reads are
    // immediate, and no clock change is kept for the rest of the campaign.
    const baseline = await read('scoutWorld.reads');
    await read("(() => { Object.defineProperty(document, 'hidden', {value:true,configurable:true}); document.dispatchEvent(new Event('visibilitychange')); Date.now=watchNow; Object.assign(scoutWorld,{ore:3,height:390}) })()");
    await wait("$('.gw-sentry')?.innerText.includes('Paused')");
    assert.equal(await read('scoutWorld.reads'),baseline,'hidden tab should not make a read');
    await read("delete document.hidden, document.dispatchEvent(new Event('visibilitychange'))");
    await wait("$('.gw-feedback').innerText.includes('Conditions changed')");
    assert.ok(await read("$('.gw-diff').innerText.includes('Stored ore')"));
    assert.equal(await read("$('.gw-sentry').classList.contains('watching')"),false);
    assert.equal(await read('scoutWorld.reads'), baseline + 2, 'one main read and one consistency read');
    if (!view.mobile) {
      // Cancel while the first planet response is still in flight.
      await read(`(() => {
        const fetch = window.fetch.bind(window);
        window.fetch = async (r,o) => {
          if (String(r).includes('/structs/planet/2-42')) {
            window.fetch=fetch;
            window.sentrySignal=o.signal;
            await new Promise(done=>{window.releaseSentry=done});
          }
          return fetch(r,o);
        };
        Date.now=()=>watchNow()-91000;
      })()`);
      await tap('sentry');
      await read('Date.now=watchNow');
      await wait("!!window.releaseSentry && $('.gw-sentry')?.innerText.includes('Checking')");
      // Wait out the previous clipboard / XP notices before targeting a
      // button near the lower edge of the scrolling pane.
      await wait("!$('.gw-notices .toast') && !$('.gw-notices .banner')");
      await tap('sentry');
      await wait("!$('.gw-sentry').classList.contains('watching')");
      assert.equal(await read("sentrySignal.aborted"),true,'cancel did not stop the outstanding planet read');
      await read('(() => { scoutWorld.ore=2; releaseSentry(); })()');
      await sleep(250);
      assert.equal(await read("$('.gw-stats dd').textContent"),'3', 'cancelled read replaced the last good sighting');
    }
    await read("Date.now=watchNow");
    await go(url.slice(site.base.length));
    await wait("$('.gw-body').textContent.includes('unverified')");
    await read('Object.assign(scoutWorld,{away:false,visitors:1,height:410})');
    await tap('scan');
    await wait("$('.gw-diff')?.innerText.includes('Full')");
    assert.ok(await read("$('.gw-diff').innerText.includes('Away → Online')"));
    await shot('comparison');
    await tap('!.gw-results a[href^="/watch/maker/"]');
    await wait("!!$('.gw-hulls button')");
    await tap('!.gw-hulls button');
    await shot('maker');
    await tap('save-maker');
    await wait("!!$('.gw-design [data-k=gw-copy]')");
    if (!view.mobile) {
      await tap('!.gw-design [data-k=gw-copy]');
      await wait('window.copied !== ' + JSON.stringify(url));
      blueprintLink = await read('window.copied');
    }
    assert.ok(await read("$('.gw-design a[href^=\"/sim/\"]') && !!$('.gw-design a[href^=\"/economy/depot/hull-\"]')"));
    await go('/watch/captain/2-42');
    await wait("!!$('.gw-body.captain .gw-summary')");
    await tap('scan');
    await wait("!!$('[data-k=gw-save-hold]')");
    await tap('assess');
    await wait("$('.gw-body').innerText.includes('All visitor slots')");
    assert.equal(await read("!!$('[data-k=gw-review]')"), false, 'full slots allowed raid review');
    await read("(() => { const s=$('[data-k=gw-why]'); s.value='slot'; s.dispatchEvent(new Event('change')); })()");
    await shot('captain');
    await tap('save-hold');
    await wait("!!$('.gw-save a[href^=\"/watch/scout/\"]')");
    assert.ok(await read("$('.gw-save').textContent.includes('Wait for a visitor slot')"));
    await tap('copy');
    const holdLink = await wait("window.copied.includes('brief=') && window.copied");
    await read('Date.now=()=>watchNow()+120001');
    await tap('save-review');
    await wait("$('.gw-feedback').textContent.includes('Check again')");
    assert.equal(await read("!!$('[data-k=gw-save-review]')"), false, 'expired decision could be logged');
    await read('Date.now=watchNow');
    await go(holdLink.slice(site.base.length));
    await wait("$('.gw-body h2')?.textContent.includes('Wait for a visitor slot')");
    assert.equal(await read("!!$('[data-k=gw-save-hold]')"), false);
    await go('/watch');
    await wait("$('.gw-lead h2')?.textContent.includes('Wait for a visitor slot')");
    await shot('hold-lead');
    await tap('!.gw-trail summary');
    await wait("$('.gw-trail a.captain')?.href === " + JSON.stringify(holdLink));
    assert.equal(await read("document.querySelectorAll('.gw-trail a').length"),3);
    if (!view.mobile) await checkRotation({ b, read, wait, shot });
    await tap('!.gw-nav a[href="/watch/inbox"]');
    await wait("document.querySelectorAll('details.gw-entry').length===3");
    await shot('inbox');
    // Another tab adds a different decision with the same timestamp while
    // the original is open. Removal must match the report, not its index.
    await tap('!details.gw-entry summary');
    assert.equal(await read(`(() => {
      const key = Object.keys(localStorage).find(k => k.startsWith('xyz.watch.v1:') && k.endsWith(':guest'));
      const j = JSON.parse(localStorage.getItem(key));
      const first = j.reports[0];
      if (first.call !== 'hold') return false;
      j.reports.unshift({ ...first, call: 'review', reason: undefined });
      localStorage.setItem(key, JSON.stringify(j));
      return true;
    })()`), true);
    await tap('remove');
    await wait("document.querySelectorAll('details.gw-entry').length===3 && $('details.gw-entry summary').textContent.includes('Review requested')");
    assert.equal(await read("document.activeElement === $('details.gw-entry summary')"), true);
    await go('/watch/report#brief=invalid');
    await wait("$('.gw-body').innerText.includes('Unreadable handoff')");
    await go('/watch/scout');
    await wait("!!$('.gw-body.scout .gw-summary')");
    await read('scoutWorld.offline=true');
    await tap('scan');
    await wait("!!$('.gw-feedback .gw-caution')");
    assert.ok(await read("$('.gw-summary').innerText.includes('Orbit full')"));
    await read('scoutWorld.offline=false');
    // Inject public receipts, never a counter or text in the UI. An outsider's
    // event must not appear in the default guild's observed activity.
    await read(`(() => {
      const {store} = __structs;
      store.players.set('1-9', {id:'1-9',guildId:'0-5',name:'Juno'});
      for (const [i,kind] of ['mine','attack','explore','mine'].entries()) {
        store.feed.push({ kind, playerId: i === 3 ? '1-42' : '1-9', planetId:'2-42', at:Date.now() - i*3600000,
          text:'unsafe fixture text',tone:'hint',height:401-i });
      }
    })()`);
    await go('/watch/log');
    await wait("document.querySelectorAll('.gw-event').length===3");
    assert.ok(await read("$('.gw-feed').innerText.includes('Juno') && !$('.gw-feed').innerText.includes('Vega')"));
    assert.equal(await read("document.querySelectorAll('.gw-bars .signal').length"),3);
    await shot('log');
    await tap('filter-maker');
    await wait("document.querySelectorAll('.gw-event').length===1 && $('.gw-feed').innerText.includes('Ore mined')");
    await tap('filter-captain');
    await wait("$('.gw-feed').innerText.includes('Attack recorded')");
    // Same roster, but old, undated and future receipts arrived after the
    // player opened the log. They must not become three new hourly counts.
    await go('/watch');
    await wait("!!$('.gw-post')");
    await read(`(() => {
      const {store}=__structs;
      for (const [i,hours] of [-27, 0, 1].entries()) {
        store.feed.push({kind:'refine',playerId:'1-9',planetId:'2-9',at:Date.now()+hours*3600000,
          height:800+i, replay:i===1, tone:'hint', text:'late'});
      }
    })()`);
    await go('/watch/log');
    await wait("document.querySelectorAll('.gw-event').length===6");
    assert.equal(await read("document.querySelectorAll('.gw-bars .signal').length"),3);
    await tap('unseen-unclear');
    await wait("document.querySelectorAll('.gw-event').length===2 && $('.gw-feed').innerText.includes('Clock ahead') && $('.gw-feed [data-event=\"1-9:refine:801\"] time')?.textContent==='Time unknown'");
    assert.doesNotMatch(await read("$('.gw-feed').innerText"), /#\d+/);
    await shot('time-unclear');
    await tap('unseen-earlier');
    await wait("document.querySelectorAll('.gw-event').length===1 && $('.gw-feed').innerText.includes('Before chart')");
    await read("$('.gw-event').scrollIntoView({block:'center',behavior:'instant'})");
    await wait("$('[data-k=gw-seen]').getAttribute('aria-disabled') === 'false'");
    await tap('seen');
    await wait("!$('.gw-event') && $('.gw-feed').textContent.includes('No unseen')");
    assert.ok(await read("$('[data-k=gw-unseen-unclear]').textContent.startsWith('2 ')"));
    await tap('unseen-chart');
    await wait("document.querySelectorAll('.gw-event').length===3");
    // A two-day absence. Deliver fixtures only to the local feed observers.
    // An older industrial action must not change the first missed combat.
    await read(`(() => {
      const hour = 3600000, start = Math.floor(Date.now()/(8*hour))*8*hour - 48*hour;
      const key = Object.keys(localStorage).find(k => k.endsWith(':seen:0-5'));
      const send = (height, minutes, kind='attack') => {
        const item = {kind, height, playerId:'1-9', planetId:'2-9', at:start+minutes*60000, tone:'hint', text:'fixture'};
        for (const receive of __structs.store.feedL) receive(item);
      };
      window.shiftTest = {send, start, key, seen:localStorage.getItem(key)};
      send(850,-1440,'mine');
      for (let i=0;i<35;i++) send(900+i,60+i);
      send(940,16*60);
    })()`);
    await tap('filter-captain');
    await wait("$('[data-k=gw-unseen-earlier]').textContent.startsWith('36 ')");
    await tap('oldest');
    await wait("document.activeElement.dataset.event === '1-9:attack:900' && document.querySelectorAll('.gw-event').length===30");
    assert.equal(await read("Number($('.gw select[aria-label=\"Time range\"]').value)===shiftTest.start"),true);
    assert.ok(await read("$('.gw-event').dataset.event==='1-9:attack:900' && $('.gw-event time').getAttribute('aria-label')?.includes('Unseen')"));
    assert.match(await read("$('.gw-event time').textContent"), /\d\d:\d\d:\d\d UTC/);
    assert.equal(await read("Date.parse($('.gw-event time').dateTime)"),await read('shiftTest.start + 3600000'));
    await shot('oldest-unseen');
    // A late receipt prepends without stealing focus. A correction moves
    // the focused action out of the selected shift and hands focus on.
    await read('shiftTest.send(899, 30)');
    await wait("$('.gw-event').dataset.event === '1-9:attack:899' && document.activeElement.dataset.event === '1-9:attack:900'");
    await read('shiftTest.send(900,-30)');
    await wait("document.activeElement.dataset.event === '1-9:attack:901' && Number($('.gw select[aria-label=\"Time range\"]').value)===shiftTest.start");
    await tap('next-shift');
    await wait("document.activeElement.dataset.event === '1-9:attack:940' && document.querySelectorAll('.gw-event').length===1");
    await tap('oldest');
    await wait("document.activeElement.dataset.event === '1-9:attack:900' && document.querySelectorAll('.gw-event').length===1");
    assert.ok(await read('shiftTest.seen && shiftTest.seen === localStorage.getItem(shiftTest.key)'), 'review never acknowledges entries');
    await read('delete window.shiftTest');
    await tap('latest');
    await tap('filter-maker');
    // Typed public receipts can describe the exact hull and production
    // step. Re-delivering a receipt must not duplicate the trade.
    await read(`(() => {
      const tx = {height:7771,time:Date.now(),hash:'',events:[
        {type:'EventFleetDepotShipOut',data:{eventFleetDepotShipOutDetail:{playerId:'1-9',structId:'5-44',typeId:'10',depotId:'12-5'}}},
        {type:'EventProduction',data:{action:'credited',creditedStep:2,payout:false,production:{playerId:'1-9',planetId:'2-9',kind:1,required:3}}}
      ]};
      for (const fn of __structs.live.txL) {fn(tx);fn(tx);}
    })()`);
    await wait("$('.gw-feed').textContent.includes('Juno · SAM Launcher · the depot') && $('.gw-feed').textContent.includes('Juno · Mining 2/3 · ')");
    assert.equal(await read("document.querySelectorAll('.gw-feed a[href$=\"/economy/depot/12-5\"]').length"),1);
    await read("$('.gw-feed a[href$=\"/economy/depot/12-5\"]').scrollIntoView({block:'center',behavior:'instant'})");
    await shot('industry');
    await go('/watch');
    await wait("!!$('.gw-stations')");
    await tap('!.gw-bottom a[href$=patrol]');
    await wait("!!$('.watch-drill')");
    await shot('patrol');
    await checkDrills(b);
    await checkPatrol(b);
    await checkCrew({ b, wait, tap, go, read, shot });
    await checkLeads({ wait, tap, go, read, shot });
    assert.equal(await read('scoutWorld.writes'), 0);
    assert.equal(await read('__structs.txq.jobs.length'), 0);
    console.log('Watch · ' + view.w + '×' + view.h + ' · crew, scout, sentry, handoff, change, hull, hold, invalid link, offline, drills, daily patrol, no writes');
  } catch (e) {
    if (process.env.STUDIO_WATCH_SHOTS) writeFileSync(process.env.STUDIO_WATCH_SHOTS + '/fail-' + view.w + '.jpg', await b.shot('jpeg', 90));
    console.log(b.problems.slice(0, 3));
    throw e;
  } finally { await b.close(); }
}
// Follow the desktop manufacturer's URL in a completely new phone profile.
// Nothing in the sender's device journal or service record is available.
async function receive(link) {
  assert.ok(link?.startsWith(site.base + '/watch/report#brief='));
  const b = await openBrowser({ w: 390, h: 844, mobile: true }, options);
  try {
    const wait = async expr => {
      for (const end = Date.now() + 18000; Date.now() < end; await sleep(90)) {
        if (await b.evaluate(expr)) return;
      }
      throw Error('New profile waiting for ' + expr + '\n' + await b.evaluate('document.body.innerText.slice(-380)'));
    };
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    await b.send('Page.navigate', { url: link });
    await wait(`!document.querySelector('#boot') && document.querySelector('.gw-body')?.textContent.includes('unverified')`);
    const title = await b.evaluate("document.querySelector('.gw-body h2').textContent");
    assert.ok(title.includes('vs Air'));
    assert.equal(await b.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('xyz.watch.v1:')).length"), 0);
    assert.equal(await b.evaluate("!!document.querySelector('.gw-design')"), false);
    assert.deepEqual(await b.evaluate("JSON.parse(localStorage.getItem('structs.record.v1') || '{}').missions || []"), []);
    await b.evaluate("Object.assign(scoutWorld,{height:430,owner:'1-45',away:false,visitors:0,ore:2,layer:'land'}); document.querySelector('[data-k=gw-scan]').click()");
    await wait("document.querySelector('.gw-diff')?.textContent.includes('Owner')");
    assert.ok(await b.evaluate("document.querySelector('.gw-diff').textContent.includes('Air → Land')"));
    assert.ok(title.startsWith(await b.evaluate("document.querySelector('.gw-design h2').textContent")));
    assert.ok(await b.evaluate("document.querySelector('.gw-feedback').textContent.includes('Owner changed')"));
    await b.evaluate("document.querySelector('[data-k=gw-match]').click()");
    assert.ok(await b.evaluate("document.querySelector('[data-k=gw-layer-land]').getAttribute('aria-pressed') === 'true'"));
    assert.equal(await b.evaluate("!!document.querySelector('.gw-design h2')"),false, 'old design carried across a layer change');
    assert.equal(await b.evaluate('scoutWorld.writes + __structs.txq.jobs.length'), 0);
    console.log('Fresh phone profile · blueprint restored, owner and layer changes shown, zero automatic credit or writes');
  } finally { await b.close(); }
}

try {
  if (process.argv.includes('--landscape')) {
    for (const view of [{ w: 568, h: 320, mobile: true }, { w: 844, h: 390, mobile: true }]) await shift(view);
  } else {
    for (const view of [{ w: 1440, h: 900 }, { w: 390, h: 844, mobile: true }, { w: 320, h: 568, mobile: true }]) await shift(view);
    await receive(blueprintLink);
  }
} finally { await site.close(); }
