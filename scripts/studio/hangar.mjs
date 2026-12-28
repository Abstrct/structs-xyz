/* Run with node scripts/studio/hangar.mjs. Exercise the built client with a fake
 * directory, an in-memory account and a guild that says no, then accepts. The
 * browser has a new profile, outgoing network requests are blocked, and there
 * are no real keys or transactions. Set STUDIO_HANGAR_SHOTS for screenshots. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openBrowser, PAD_STUB, padPress, serveSite, sleep } from './cdp.mjs';

const shots = process.env.STUDIO_HANGAR_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

function offline() {
  window.WebSocket = class extends EventTarget { close() {} };
  const rows = ['Ember Fleet', 'Perseus Holding Company', 'Rogue'].map((name, i) => ({
    id: '0-' + (10 + i), index: String(10 + i), name, endpoint: 'https://guild' + i + '.invalid/guild.json',
    joinInfusionMinimum: '5000000',
  }));
  const f = window.fixture = { requests: [], signed: [], jobs: [], accept: false, pid: '1-5800' };
  const fetchLocal = window.fetch.bind(window);
  window.fetch = async (request, init = {}) => {
    const url = new URL(request.url || request, location.href);
    const path = url.pathname;
    if (path === '/structs/guild') return Response.json({ Guild: rows });
    if (path === '/structs/player') return Response.json({ Player: [] });
    if (path === '/structs/fleet') return Response.json({ Fleet: [] });
    const guild = rows.find(g => g.endpoint === url.href);
    if (guild) return Response.json({ guild: {
      ...guild, tag: guild.name.slice(0, 3).toUpperCase(), description: 'A squadron standing by at the edge of the galaxy.',
      services: { guild_api: url.origin + '/api' },
    } });
    if (url.hostname.endsWith('.invalid')) {
      if (path === '/api/timestamp') {
        if (url.hostname === 'guild2.invalid' && init.mode !== 'no-cors') throw new TypeError('CORS refusal');
        return Response.json({ timestamp: 0 });
      }
      if (path === '/api/auth/signup' && init.method === 'POST') {
        f.requests.push(JSON.parse(init.body));
        return f.accept ? Response.json({ success: true }, { status: 202 })
          : Response.json(f.noReason ? {} : { errors: { guild: 'The guild is temporarily closed' } }, { status: 403 });
      }
    }
    if (path === '/structs/address/fixture') return Response.json({ playerId: f.requests.length === 2 ? f.pid : '1-0' });
    if (path === '/structs/player/' + f.pid) {
      if (f.failRead) throw new TypeError('Missing planet read');
      return Response.json({ Player: { id: f.pid, planetId: '' } });
    }
    if (url.origin === location.origin && (init.method || request.method || 'GET') === 'GET') return fetchLocal(request, init);
    throw new TypeError('Offline fixture');
  };
}

function installDoubles() {
  const { wallet, empire, pow, store, txq } = window.__structs;
  const f = window.fixture;
  const accounts = [];
  Object.defineProperties(wallet, {
    accounts: { value: accounts },
    state: { get: () => accounts.length ? 'unlocked' : 'empty' },
    unlocked: { get: () => !!accounts.length },
  });
  wallet.createInstant = async () => {
    if (accounts.length) throw new Error('Duplicate creation');
    accounts.push({ index: 0, role: 'primary', address: 'fixture' });
    wallet.emit();
  };
  wallet.setAccount = (i, patch) => { Object.assign(accounts[i], patch); wallet.emit(); };
  wallet.key = () => { throw new Error('No real keys in this test'); };
  wallet.signMessage = (i, message) => {
    f.signed.push(message);
    return { address: accounts[i].address, signature: 'fixture', pubkey: 'fixture' };
  };
  txq.enqueue = m => { f.jobs.push(m); return { status: 'waiting', msgs: [m] }; };
  pow.settings.enabled = false;
  empire.refresh = async () => {};
  store.coreLoaded = true;
  store.members = id => ({ '0-10': 212, '0-11': 847, '0-12': 900 })[id];
}

async function run(site, mobile) {
  const w = mobile ? 390 : 1440, h = mobile ? 844 : 900;
  const init = '(' + offline + ')();' + (mobile ? '' : PAD_STUB);
  const b = await openBrowser({ w, h, mobile, dpr: 1 }, { siteBase: site.base, init,
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = expr => b.evaluate(`(() => { const $ = sel => document.querySelector(sel), f = window.fixture; return (${expr}); })()`);
  const until = async expr => {
    for (const end = Date.now() + 30000; Date.now() < end; await sleep(80)) {
      const result = await read(expr);
      if (result) return result;
    }
    throw Error('Waiting for ' + expr + '\n' + await read('document.body.innerText.slice(0,500)'));
  };
  const tap = async selector => {
    const sel = JSON.stringify(selector);
    await read(`$(${sel})?.scrollIntoView({block:'nearest'})`);
    const point = await until(`(() => {
      const el = $(${sel}); if (!el || el.disabled) return false;
      const {left,top,width,height} = el.getBoundingClientRect();
      const x = left+width/2, y = top+height/2;
      return el.contains(document.elementFromPoint(x,y)) && {x,y};
    })()`);
    if (mobile) {
      await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { ...point, type, button: 'left', clickCount: 1 });
    await sleep(120);
  };
  const check = async name => {
    await sleep(250);
    assert.deepEqual(await read(`[...document.querySelectorAll('.su button')].filter(el =>
      (el.offsetWidth && (el.offsetWidth < 40 || el.offsetHeight < 40)) || el.getBoundingClientRect().right > innerWidth + 1
    ).map(el => el.innerText)`), [], 'small or clipped buttons at ' + name);
    assert.ok(await read(`$('.su-stage').offsetHeight > 80 && $('.su-stage').offsetWidth > 160`), 'no space for the lift');
    if (shots) writeFileSync(join(shots, w + '-' + name + '.jpg'), await b.shot('jpeg', 92));
  };
  const resize = async (width, height) => {
    await b.send('Emulation.setDeviceMetricsOverride', { width, height, mobile, deviceScaleFactor: 1 });
    await until(`innerWidth === ${width} && innerHeight === ${height}`);
  };
  const next = '.su [data-act="next"]';
  const back = '.su [data-act="back"]';
  const selected = `$('button.su-guild[aria-checked="true"]')?.dataset.id`;
  const setName = value => read(`(() => {const n = $('.su-input'); n.value = ${JSON.stringify(value)}; n.dispatchEvent(new Event('input'));})()`);
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    await b.send('Page.navigate', { url: site.base + '/lobby' });
    await until(`!!$('.su-droid') && !$('#boot') && !!window.__structs.screens().lobby.preview.mesh`);
    await b.evaluate('(' + installDoubles + ')()');
    await check('droid');
    await resize(mobile ? 844 : 640, mobile ? 390 : 480);
    await check(mobile ? 'landscape' : 'tv');
    await resize(w, h);
    await tap('.su-side button');
    await until(`!!$('.vault-back .phrase-input')`);
    await tap('.vault-back [aria-label="Close"]');
    // A field key can't sign up as a new player. It must still have a route
    // back to the account switcher even without its own player id.
    await read(`(() => { const w = __structs.wallet; w.accounts.push({ index: 0, role: 'key', address: 'test' }); w.emit(); })()`);
    await until(`!!$('.su-locked')`);
    await tap(next);
    await until(`!!$('.vault-back .acct-list') && !$('.vault-back .guild-pick')`);
    await tap('.vault-back [aria-label="Close"]');
    await read(`(() => { const w = __structs.wallet; w.accounts.pop(); w.emit(); })()`);
    await until(`!!$('.su-droid')`);
    // A different build can share the same glow and gait. Test the actual
    // five parts, and keep the readable summary independent of those codes.
    const parts = () => read(`JSON.parse(sessionStorage.getItem('structs.lobby.draft')).attrs`);
    const before = await parts();
    const label = await read(`$('.su-spec').textContent`);
    if (mobile) await tap('.pr-roll');
    else await padPress(b, 'X');
    assert.notDeepEqual(await parts(), before);
    await tap('[aria-label="Undo part change"]');
    assert.deepEqual(await parts(), before);
    assert.equal(await read(`$('.su-spec').textContent`), label);
    await tap('[aria-label="Next head"]');
    const draft = await read(`JSON.parse(sessionStorage.getItem('structs.lobby.draft')).attrs`);
    if (mobile) await tap(next);
    else await padPress(b, 'START');
    await until(`!!$('.su-input')`);
    for (const value of ['A1', 'A b', 'a.b', 'a'.repeat(21)]) {
      await setName(value); await tap(next);
      assert.ok(await read(`$('.su-name .su-err')?.textContent`), 'accepted invalid name ' + value);
    }
    await setName('Nova-31');
    await check('name');
    if (mobile) await tap(next);
    else await padPress(b, 'START');
    await until(`document.querySelectorAll('button.su-guild').length === 2`);
    assert.equal(await read(selected), '0-11', 'largest reachable guild must lead');
    await check('guild');
    assert.doesNotMatch(await read("$('.su-guild').innerText"),/\b0-\d+\b/);
    if (mobile) await tap('button[data-id="0-10"]');
    else await padPress(b, 'DOWN');
    assert.equal(await read(selected), '0-10');
    await tap(next);
    await until(`!!$('.su-review')`);
    if (!mobile) await padPress(b, 'START');
    assert.deepEqual(await read('[f.signed.length,f.requests.length,__structs.wallet.accounts.length]'), [0, 0, 0]);
    await check('review');
    assert.doesNotMatch(await read("$('.su-review').innerText"),/\b0-\d+\b/);
    if (mobile) await tap(back);
    else await padPress(b, 'B');
    await until(`${selected} === '0-10'`);
    await tap(next);
    await read(`f.noReason = ${mobile}`);
    await tap('[data-act="launch"]');
    await until(`$('.su-arrival .su-err')?.textContent.includes('${mobile?'choose another guild':'temporarily closed'}')`);
    assert.doesNotMatch(await read("$('.su-arrival .su-err').textContent"),/HTTP|403/);
    assert.deepEqual(await read('f.signed'), ['GUILD0-10ADDRESSfixtureNONCE0']);
    const request = await read('f.requests[0]');
    assert.equal(request.username, 'Nova-31');
    assert.equal(request.guild_id, '0-10');
    assert.deepEqual(JSON.parse(request.pfp_client_render_attributes), draft);
    assert.equal(await read("!!$('.toasts .has-action')"),false,'the visible launch panel already offers retry');
    await check('stalled');
    // A failed read cannot authorize an automatic Explore. The campaign
    // has a separate retry flow once the host is answering again.
    await read(`f.failRead = ${mobile}`);
    await read('f.accept = true');
    await tap('.su-arrival .su-go .primary');
    await until(`!!$('.su-arrival .su-step.now') && f.requests.length === 2`);
    await check('signing-in');
    await until(`!!$('.su-backup') && !!$('.su-arrival [data-act="next"]')`);
    assert.doesNotMatch(await read("$('.toasts')?.innerText || ''"),/Welcome to/,'one greeting on landing');
    await check('landed');
    assert.equal(await read("$('.su-arrival .su-go .primary').dataset.act"),'bridge');
    assert.doesNotMatch(await read("$('.su-arrival').innerText"),/\b\d+-\d+\b/);
    assert.match(await read("$('.su-spec').textContent"),/glow · (Walker|Hover)/);
    assert.match(await read("$('.su-arrival').textContent"),/Build Lasersword/);
    assert.deepEqual(await read('f.requests[1]'), request);
    assert.deepEqual(await read('f.jobs.map(j=>j.typeUrl)'), mobile ? [] : ['/structs.structs.MsgPlanetExplore']);
    const destination = mobile ? '/live' : '/command';
    await tap(mobile ? '.su-arrival [data-act="bridge"]' : next);
    await until(`location.pathname.endsWith('${destination}') && !!$('.screen.${mobile ? 'voyage' : 'command'}')`);
    assert.equal(await read('f.requests.length'), 2, 'opening the bridge must not resubmit enlistment');
    assert.equal(await read(`sessionStorage.getItem('structs.lobby.draft')`), null);
    assert.deepEqual(b.problems, []);
    console.log('Hangar', w, mobile ? 'touch' : 'mouse + pad', 'passed through ' + destination);
  } finally { await b.close(); }
}

const site = await serveSite();
try {
  await run(site, false);
  await run(site, true);
} finally { await site.close(); }
