/* Four handoffs across five isolated profiles. Only a copied link crosses
 * between profiles. No sign-in,
 * transaction transport, shared storage, remote browser or live chat. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { scoutFixture } from './watchScout.mjs';
import { installCrew } from './watchCrew.mjs';

Object.assign(process.env, { VITE_GRASS_URL: 'off', VITE_LCD_URL: 'https://fixture.invalid',
  VITE_RPC_URL: 'https://fixture.invalid', VITE_RPC_WS_URL: 'wss://fixture.invalid/websocket' });
function offline() {
  const local = window.fetch.bind(window);
  window.depotReads = 0;
  window.fetch = async (r, o) => {
    const url = new URL(r.url || r, location.href);
    if (url.origin === location.origin) return local(r, o);
    if (url.pathname === '/structs/fleet-depot/12-3') {
      window.depotReads++;
      const types = ['5', '7', '10'];
      return Response.json({ view: {
        depot: { id: '12-3', substationId: '4-3', listings: types.map(typeId =>
          ({ typeId, bid: '800', ask: '1137', stock: '2', maximum: '3' })) },
        guildId: '0-3', denom: 'uguild.0-3', vaultAddress: 'structs1test', height: String(scoutWorld.height),
        supply: '2600000', draw: '1500000', fills: types.map(typeId => ({ typeId, bidQuantity: '1', askQuantity: '2' })),
      } });
    }
    return Response.json({ Guild: [{ id: '0-5' }], tx_responses: [], total: '0' });
  };
  window.WebSocket = class extends EventTarget {
    static OPEN = 1;
    readyState = 0;
    close() { this.readyState = 3; }
    send() { scoutWorld.writes++; throw Error('Unexpected write'); }
  };
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.copied = t; } } });
}
const site = await serveSite();
const options = { siteBase: site.base, init: '(' + offline + ')();(' + scoutFixture + ')();',
  flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] };

async function member(view, path, run) {
  const b = await openBrowser(view, options);
  const read = expr => b.evaluate('(() => {const $=s=>document.querySelector(s);return (' + expr + ')})()');
  const wait = async (expr, timeout = 15000) => {
    for (const end = Date.now() + timeout; Date.now() < end; await sleep(60)) {
      const result = await read(expr);
      if (result) return result;
    }
    throw Error('Waiting for ' + expr + '\n' + await read("document.body.innerText.slice(-1000)"));
  };
  const shot = async name => {
    if (process.env.STUDIO_WATCH_SHOTS) writeFileSync(process.env.STUDIO_WATCH_SHOTS + '/relay-' + name + '.jpg', await b.shot('jpeg', 90));
    assert.ok(await read("$('.gw').clientWidth >= $('.gw').scrollWidth-1"), name);
  };
  const tap = async key => {
    const selector = JSON.stringify(key.startsWith('!') ? key.slice(1) : '[data-k="gw-' + key + '"]');
    await wait('!!$(' + selector + ')');
    await read('$(' + selector + ').scrollIntoView({block:"center",behavior:"instant"})');
    if (view.mobile) await read('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
    const point = await wait('(() => {const e=$(' + selector + '), r=e.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;return !e.disabled && e.contains(document.elementFromPoint(x,y)) && {x,y}})()');
    if (view.mobile) {
      await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      for (const type of ['mousePressed','mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    }
  };
  const crew = async () => {
    await b.evaluate('(' + installCrew + ')()');
    await wait("!!__structs.empire.commander?.structs.get('5-18')");
  };
  const copy = async () => {
    await tap('copy');
    const url = await wait('window.copied');
    assert.ok(url.startsWith(site.base + '/watch/report#brief='));
    return url;
  };
  const world = data => read("Object.assign(scoutWorld," + JSON.stringify(data) + ")");
  const reports = () => read("JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith('xyz.watch.v1:'))) || '{}').reports || []");
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    assert.ok(path.startsWith(site.base + '/watch/'));
    await b.send('Page.navigate', { url: path });
    await wait("!$('#boot') && !!$('[data-k=gw-scan]')", 30000);
    assert.equal(await read('scoutWorld.reads'), 0);
    assert.deepEqual(await reports(), []);
    const value = await run({ read, wait, world, tap, copy, shot, crew, reports });
    assert.equal(await read('scoutWorld.writes + __structs.txq.jobs.length'), 0);
    assert.deepEqual(b.problems, []);
    return value;
  } catch (e) {
    if (process.env.STUDIO_WATCH_SHOTS) await shot('failure');
    throw e;
  } finally { await b.close(); }
}

try {
  const scout = await member({ w: 1440, h: 900 }, site.base + '/watch/scout/2-42', async ({ world, tap, copy, wait }) => {
    await world({ away:false, height:710, ore:8 });
    await tap('scan');
    await tap('save-scout');
    await wait("!!$('.gw-save a[href$=\"maker/2-42\"]')");
    return copy();
  });
  const maker = await member({ w: 390, h: 844, mobile:true }, scout, async ({ read, world, crew, tap, copy, wait, shot, reports }) => {
    await crew();
    await wait("$('.gw-suggestion')?.textContent.includes('Manufacturer')");
    await shot('scout-link');
    await tap('reply-maker');
    await wait("$('.gw-reply .maker').getAttribute('aria-pressed') === 'true'");
    assert.equal(await read('scoutWorld.reads'),0);
    assert.deepEqual(await reports(), []);
    // Same Air target, but now hidden. SAM remains in the market. It cannot
    // hit this flagship until it becomes visible on the second scan.
    await world({ away:false, height:719, ore:6, guildId:'0-2', hidden:true });
    await tap('scan');
    await tap('hull-5');
    await tap('supply-open');
    // The picker exists before Chrome finishes dispatching the touch click.
    // Scroll towards Check supply only after the disclosure has opened.
    await wait("$('.gw-supply[open] [data-k=gw-depot-id]')?.value === '12-3'");
    assert.doesNotMatch(await read("$('.gw-supply').innerText"), /\b12-3\b|\b0-3\b/);
    await tap('supply');
    await wait("!!$('[data-k=gw-source-7]')");
    assert.equal(await read("!!$('[data-k=gw-source-10], [data-k=gw-hull-10]')"), false);
    assert.equal(await read('window.depotReads'), 1);
    await world({ height:720, hidden:false });
    await tap('scan');
    await tap('hull-5');
    await tap('supply-open');
    await wait("$('.gw-supply')?.open");
    assert.equal(await read("!!$('[data-k=gw-source-10]')"), false, 'Old offer leaked across scans');
    await tap('supply');
    await tap('source-10');
    assert.equal(await read('window.depotReads'), 2);
    await wait("$('.gw-design h2')?.textContent === 'SAM Launcher'");
    await read("$('.gw-power').open=true");
    await tap('lower');
    await wait("$('.gw-design').textContent.includes('Practice') && $('.gw-design').textContent.includes('/ Grid')");
    await shot('grid');
    // The same maker can request a hull without sending a private target,
    // then send the scout's checked planet to the fleet commander separately.
    await tap('request');
    await tap('!.gw-supply [data-k=gw-copy]');
    const request = await wait('window.copied');
    const [version, design] = JSON.parse(Buffer.from(request.split('#brief=')[1], 'base64url').toString());
    assert.equal(version, 1);
    assert.deepEqual(design, { role:'maker', hull:10, layer:'air', depot:'12-3', at:design.at });
    assert.deepEqual(await reports(), []);
    await read('window.copied = null');
    await tap('save-maker');
    await tap('!.gw-save [data-k=gw-copy]');
    const url = await wait('window.copied');
    assert.ok(url.startsWith(site.base + '/watch/report#brief=') && url !== request);
    console.log('Private target, crew and power limit stayed out of the supply request. Separate blueprint retained the target.');
    const saved = await reports();
    assert.equal(saved.length, 1);
    assert.equal(saved[0].sight.height, 720);
    assert.equal(saved[0].role, 'maker');
    assert.doesNotMatch(JSON.stringify(saved), /"1137"|uguild|12-3|vaultAddress|depot/);
    console.log('Concealment excluded stocked SAM until next scan. Guild 0-3 supplied the new design. No market data saved.');
    return url;
  });
  const selected = maker.replace('/watch/report#', '/watch/report/captain#');
  const decision = await member({ w: 320, h: 568, mobile:true }, selected, async ({ read, world, crew, tap, copy, wait, shot, reports }) => {
    await crew();
    await wait("$('.gw-suggestion')?.textContent.includes('Fleet Commander')");
    assert.equal(await read("$('.gw-reply .captain').getAttribute('aria-pressed')"), 'true');
    assert.equal(await read('scoutWorld.reads'),0);
    assert.equal(await read("!!$('[data-k=gw-save-hold]')"), false);
    await world({ away:false, visitors:1, height:730, guarded:true, guildId:'0-2' });
    await tap('scan');
    await tap('assess');
    await wait("$('.gw-roster')?.textContent.includes('Matches plan')");
    assert.ok(await read("$('.gw-roster').textContent.includes('SAM Launcher') && $('.gw-body').textContent.includes('1 guard link')"));
    assert.equal(await read("$('.gw-verdict h2').textContent"),'Hold position');
    assert.match(await read("$('.gw-roster').textContent"), /Home · .+ · Land → Air.*RPTR Missile · 5 charge/);
    assert.doesNotMatch(await read("$('.gw-roster').innerText"), /\b[01259]-\d+\b|slot \d+/);
    assert.ok(await read("$('.gw-body').textContent.includes('Readiness unknown') && !!$('.gw-verdict ~ .gw-buttons a[href$=\"/planet/2-42\"]')"));
    assert.equal(await read("!!$('[data-k=gw-review]')"),false);
    assert.equal(await read('window.depotReads'), 0, 'A shared plan triggered a supply read');
    await wait("!!$('[data-k=gw-prepare-slot]') && !!$('[data-k=gw-prepare-intel]') && !!$('[data-k=gw-prepare-home]')");
    assert.equal(await read("!!$('[data-k=gw-prepare-escort]')"),false);
    await tap('prepare-home');
    await wait("document.activeElement===$('[data-k=gw-why]') && $('.gw-draft').textContent.includes('Home readings stay private')");
    assert.equal(await read("$('[data-k=gw-why]').value"),'home');
    assert.deepEqual(await reports(),[]);
    await read("$('.gw-draft').scrollIntoView({block:'center',behavior:'instant'})");
    await shot('home');
    await read("$('.gw-roster').scrollIntoView({block:'center',behavior:'instant'})");
    await shot('matching');
    const n = await read('scoutWorld.reads');
    await tap('reply-scout');
    await wait("!!$('[data-k=gw-save-scout]')");
    await tap('reply-captain');
    await wait("!!$('[data-k=gw-save-hold]')");
    assert.equal(await read('scoutWorld.reads'), n);
    assert.equal(await read("$('[data-k=gw-why]').value"),'','draft crossed a change of role');
    await tap('assess');
    await tap('prepare-intel');
    await wait("$('.gw-draft').textContent.includes('fresh reading')");
    await tap('prepare-slot');
    await wait("$('[data-k=gw-why]').value==='slot' && $('.gw-draft').textContent.includes('free slot')");
    assert.deepEqual(await reports(),[]);
    assert.equal(await read('scoutWorld.reads'), n);
    await tap('save-hold');
    await wait("!$('.gw-prepare') && !$('.gw-draft')");
    const url = await copy();
    assert.deepEqual((await reports()).map(b=>[b.role,b.reason,b.sight.height]), [['captain','slot',730]]);
    await world({ hidden:true, height:735 });
    await tap('scan');
    await tap('assess');
    await wait("$('.gw-roster')?.textContent.includes('revise the plan')");
    await wait("$('.gw-after')?.textContent.includes('Visitor slots still full')");
    await tap('prepare-escort');
    await wait("$('[data-k=gw-why]').value==='escort' && $('.gw-draft').textContent.includes('Manufacturer')");
    assert.ok(await read("!$('.gw-roster').textContent.includes('Matches plan') && $('.gw-suggestion').textContent.includes('Manufacturer')"));
    await shot('concealed');
    // The third reading finds a free slot while the commander has dealt
    // with the visitors and ore at home. Leave the original handoff intact.
    await read("(() => {Object.assign(homeFixture,{ore:0,visitors:0}); return __structs.empire.refresh('1-17');})()");
    await world({ visitors:0, guarded:false, hidden:false, height:738 });
    await tap('scan');
    await tap('assess');
    await wait("$('.gw-verdict h2')?.textContent==='Request review'");
    await wait("$('.gw-after')?.textContent.includes('A visitor slot reopened')");
    assert.deepEqual(await read("Array.from(document.querySelectorAll('.gw-after time[data-height]'), t => +t.dataset.height)"),
      [730,738],'comparison lost the original hold');
    assert.match(await read("$('.gw-after').textContent"), /Scans · .*:\d\d UTC → .*:\d\d UTC/);
    await read("$('.gw-after').scrollIntoView({block:'center',behavior:'instant'})");
    await shot('reopened');
    await read("Object.assign(__structs.empire.commander.fleet,{status:'away',locationId:'2-5'}), __structs.txq.emitLocal()");
    await wait("$('.gw-roster').textContent.includes('Away · ') && $('.gw-body').textContent.includes('Sailing ends your visit to ')");
    await read("$('.gw-verdict').scrollIntoView({block:'center',behavior:'instant'})");
    await shot('onward');
    assert.deepEqual((await reports()).map(b=>[b.role,b.reason,b.sight.height]), [['captain','slot',730]]);
    return url;
  });
  const comparison = await member({ w: 1280, h: 860 }, decision, async ({ read, world, tap, wait, shot, reports, crew, copy }) => {
    await wait("$('.gw-suggestion')?.textContent.includes('Scout')");
    await tap('reply-scout');
    await world({ away:true, visitors:0, ore:7, height:740, guildId:'0-2' });
    await tap('scan');
    await wait("$('.gw-diff')?.textContent.includes('Visitor slots') && $('.gw-suggestion').textContent.includes('Fleet Commander')");
    assert.match(await read("$('.gw-after')?.textContent"), /Shared hold.*A visitor slot reopened.*Scans · .* UTC → .* UTC/);
    assert.deepEqual(await read("Array.from(document.querySelectorAll('.gw-after time[data-height]'), t => +t.dataset.height)"), [730,740]);
    await read("$('.gw-after').scrollIntoView({block:'center',behavior:'instant'})");
    await shot('open');
    await tap('reply-captain');
    await wait("!!$('[data-k=gw-save-hold]')");
    // Returning to a different role must never extend a check or confer
    // command authority on a baseline that has already expired.
    await tap('reply-maker');
    await read("window.realClock=Date.now, Date.now=()=>realClock()+120001");
    await tap('reply-captain');
    await wait("$('.gw-feedback')?.textContent.includes('Check again')");
    assert.equal(await read("!!$('[data-k=gw-save-hold]')"), false);
    assert.deepEqual(await reports(),[]);
    await read('Date.now=realClock');
    await tap('reply-scout');
    await world({height:741});
    await tap('scan');
    await wait("!!$('[data-k=gw-include]')");
    const scans = await read('scoutWorld.reads');
    await tap('!.gw-save .gw-both summary');
    await wait("$('.gw-both table')?.textContent.includes('Visitors1 / 10 / 1')");
    await read("$('.gw-both').scrollIntoView({block:'center',behavior:'instant'})");
    await shot('return');
    assert.equal(await read("$('[data-k=gw-include]').getAttribute('aria-pressed')"),'false');
    await tap('include');
    await wait("$('[data-k=gw-save-scout]')?.textContent==='Save comparison'");
    await tap('include');
    await wait("$('[data-k=gw-save-scout]')?.textContent==='Save report'");
    await tap('include');
    await tap('save-scout');
    const pair = await copy();
    const paired = await reports();
    assert.deepEqual(paired.map(b=>[b.role,b.prior.height,b.sight.height]), [['scout',730,741]]);
    assert.equal(await read('scoutWorld.reads'),scans);
    assert.ok(pair.length<4096);
    const decoded = Buffer.from(pair.split('#brief=')[1], 'base64url').toString();
    assert.doesNotMatch(decoded,/Vega|"reason"|"call"|hold|captain|address/);
    await crew();
    await read("__structs.navigate('/watch/scout')");
    await wait("!!$('.gw-contacts') && !$('.gw-summary')");
    await read(`(() => {
      const {players} = __structs.store;
      players.clear();
      for (const n of [17,18,19]) players.set('1-'+n,{id:'1-'+n,planetId:'2-'+n,guildId:n===19?'0-3':''});
      $('.gw-contacts').open=true;
    })()`);
    await wait("!!$('.gw-readings p')");
    assert.equal(await read("!!$('.gw-readings button')"),false,'an account or guild member was recommended');
    await read("$('.gw-contacts').open=false");
    await wait("!$('.gw-contacts').open");
    await read(`(() => {
      const {players} = __structs.store;
      for (const n of [20,21]) players.set('1-'+n,{id:'1-'+n,planetId:'2-'+n,guildId:'0-8'});
      $('.gw-contacts').open=true;
    })()`);
    await wait("!!$('[data-k=gw-pick-2-20]')");
    const count = await read('scoutWorld.reads');
    await read("__structs.store.players.get('1-20').guildId='0-3'");
    await tap('pick-2-20');
    await wait("!!$('.gw-contacts .gw-caution') && document.activeElement===$('[data-k=gw-pick-2-21]')");
    assert.equal(await read("$('.gw-lookup input').value"),'');
    assert.equal(await read('scoutWorld.reads'),count);
    return pair;
  });
  await member({w:320,h:568,mobile:true}, comparison, async ({read,world,wait,tap,shot,reports})=>{
    await wait("$('.gw-sender')?.textContent.includes('Two scans') && $('.gw-diff')?.textContent.includes('Visitor slots')");
    assert.equal(await read("!!$('.gw-after')"),false,'received a command decision');
    assert.equal(await read("$('.gw-both table').childElementCount"),0,'collapsed comparison did unnecessary work');
    await tap('!.gw-both summary');
    await wait("$('.gw-both table')?.textContent.includes('Visitors1 / 10 / 1')");
    const facts = await read(`(() => {
      const table = $('.gw-both table');
      return {
        name: table.getAttribute('aria-label'),
        columns: [...table.querySelectorAll('th[scope=col]')].map(c=>c.textContent),
        rows: [...table.tBodies[0].rows].map(row=>[row.querySelector('th[scope=row]').textContent,
          row.cells[1].textContent,row.cells[2].textContent,!!row.cells[2].querySelector('b')]),
        spill: [...table.querySelectorAll('th,td')].some(cell=>cell.scrollWidth>cell.clientWidth+1 ||
          cell.getBoundingClientRect().left<0 || cell.getBoundingClientRect().right>innerWidth)
      };
    })()`);
    assert.equal(facts.name,'Shared scan comparison');
    assert.match(facts.columns[0], /Helion|Vega’s world|Uncharted world/);
    assert.deepEqual(facts.columns.slice(1),['Earlier','Later']);
    assert.doesNotMatch(await read("$('.gw-both table').innerText"), /\b[01259]-\d+\b/);
    const guild = await read("__structs.store.guildName('0-2')") === 'Guild 0-2' ? 'Unknown guild' : await read("__structs.store.guildName('0-2')");
    assert.match(facts.rows[2][1], /^(Vega|Unknown pilot)$/);
    assert.equal(facts.rows.length,17);
    const [, scans] = JSON.parse(Buffer.from(comparison.split('#brief=')[1], 'base64url'));
    const [prior,current] = [scans.prior,scans.sight].map(s => new Date(s.at).toISOString().slice(0,19).split('T'));
    assert.deepEqual(facts.rows.slice(0,6),[
      ['Date',prior[0],current[0],prior[0]!==current[0]],['Time UTC',prior[1],current[1],prior[1]!==current[1]],
      ['Owner',facts.rows[2][1],facts.rows[2][1],false],['Guild',guild,guild,false],
      ['Ore','4','7',true],['Visitors','1 / 1','0 / 1',true],
    ]);
    assert.equal(facts.spill,false,'phone clipped a comparison cell');
    await read("$('.gw-both table').scrollIntoView({block:'start',behavior:'instant'})");
    await shot('second-crew');
    assert.equal(await read('scoutWorld.reads'),0);
    assert.deepEqual(await reports(),[]);
    await tap('reply-captain');
    await world({away:false,visitors:1,guarded:true,height:750,ore:2,guildId:'0-2'});
    await tap('scan');
    await tap('assess');
    await wait("$('.gw-diff')?.textContent.includes('Away → Online') && $('.gw-verdict h2')?.textContent==='Hold position'");
    assert.ok(await read("$('.gw-diff').textContent.includes('Guard links') && !$('[data-k=gw-review]')"));
    await tap('reply-scout');
    await world({height:751,owner:'1-98'});
    await tap('scan');
    await wait("$('.gw-feedback')?.textContent.includes('Owner changed')");
    assert.equal(await read("!!$('[data-k=gw-include]')"),false);
    await tap('save-scout');
    assert.deepEqual((await reports()).map(r=>[r.sight.height,!!r.prior]),[[751,false]]);
  });
  console.log('Watch · five isolated profiles, four handoffs, actual grid and guns, hold, expiry, comparison, returning flagship and changed owner. Zero writes.');
} finally { await site.close(); }
