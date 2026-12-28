/* Guild Watch supply. From the repository root run node scripts/studio/watchSupply.mjs
 * with Node 22+ and Chrome. Add --timers to exercise real elapsed time.
 * Optional STUDIO_DIST=dist and STUDIO_WATCH_SHOTS=studio/reports.
 * Public v0.24 depot responses are fixtures in fresh isolated guest profiles. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep } from './cdp.mjs';

Object.assign(process.env, { VITE_GRASS_URL: 'off', VITE_LCD_URL: 'https://fixture.invalid',
  VITE_RPC_URL: 'https://fixture.invalid', VITE_RPC_WS_URL: 'wss://fixture.invalid/websocket' });

function fixture() {
  const local = window.fetch.bind(window), now = Date.now;
  const w = window.supplyTest = { requests: [], lists: 0, writes: 0, forbidden: [], clock: 0,
    height: 5000, mode: 'ok', aborted: 0, pending: null, settled: 0 };
  Date.now = () => now() + w.clock;
  w.copies = [];
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { w.copies.push(text); } } });
  window.WebSocket = class extends EventTarget { close() {} };

  const depot = index => {
    const listings = [], fills = [];
    const changed = w.height >= 5006;
    for (let id = 2; id <= 13; id++) {
      const typeId = String(id), sam = id === 10;
      if (sam && w.mode === 'missing') continue;
      // Pursuit Fighter and Tank are both in stock. Only one counters Air.
      const supplied = id === 5 || id === 9;
      const [stock, bidQuantity, askQuantity] = sam
        ? changed ? ['23','14','8'] : ['27','11','13']
        : supplied ? ['3','4','3'] : ['0','0','0'];
      const row = { typeId, stock, maximum: '42',
        bid: sam ? changed ? '9007199254740989' : '9007199254740977' : '32000',
        ask: sam ? changed ? '2100000000000000009' : '1400000000000000001' : '40000' };
      const fill = { typeId, bidQuantity, askQuantity };
      if (sam && index === 6) {
        Object.assign(row, { bid: '1007', ask: '1107', stock: '29' });
        Object.assign(fill, { bidQuantity: '9', askQuantity: '29' });
      }
      if (sam && w.mode === 'full') { row.stock = row.maximum; fill.bidQuantity = '0'; }
      if (sam && w.mode === 'bad-fill') fills.push({ ...fill, askQuantity: '1' });
      listings.push(row);
      fills.push(fill);
    }
    return { depot: { id: '12-' + index, substationId: '4-' + index, listings }, fills,
      guildId: '0-' + index, denom: 'uguild.0-' + index, vaultAddress: 'structs1depot' + index,
      supply: w.mode === 'unpowered' ? '0' : '34500000', draw: w.mode === 'unpowered' ? '0' : '19000000',
      closing: w.mode === 'closed', height: String(w.height) };
  };
  window.fetch = async (request, opts) => {
    const u = new URL(request.url || request, location.href);
    if ((opts?.method || request.method || 'GET') !== 'GET') {
      w.writes++;
      throw Error('Only public reads are allowed.');
    }
    if (u.origin === location.origin) return local(request, opts);
    const path = u.pathname, json = body => Response.json(body);
    if (path === '/structs/fleet-depot') {
      w.lists++;
      return json({ depots: [6, 5].map(depot) });
    }
    if (path === '/structs/fleet-depot/12-5' || (w.mode === 'foreign' && path === '/structs/fleet-depot/12-6')) {
      w.requests.push(path + u.search);
      const view = depot(w.mode === 'wrong-id' || w.mode === 'foreign' ? 6 : 5);
      if (w.mode === 'delay') {
        const signal = opts?.signal || request.signal;
        // Resolve even after cancellation to test protection from a late reply.
        signal?.addEventListener('abort', () => w.aborted++, { once: true });
        await new Promise(done => { w.pending = done; });
        w.pending = null;
      }
      w.settled++;
      if (w.mode === 'offline') throw new TypeError('Offline');
      return json({ view });
    }
    if (path.startsWith('/structs/fleet-depot/')) {
      w.forbidden.push(path);
      throw Error('Unexpected depot read');
    }
    if (path === '/structs/guild') return json({ Guild: [{ id: '0-5', name: 'Sunward' }, { id: '0-6', name: 'High Tide' }] });
    if (path === '/structs/player') return json({ Player: [] });
    if (path === '/structs/fleet') return json({ Fleet: [] });
    if (path.includes('/txs')) return json({ tx_responses: [], total: '0' });
    return json({});
  };
}

const yard = '/watch/maker/air-10';
const single = '/structs/fleet-depot/12-5';


async function check(base, view, incoming) {
  const b = await openBrowser(view, {
    siteBase: base, init: '(' + fixture + ')();',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
  });
  const read = expr => b.evaluate(`(() => {
    const $ = s => document.querySelector(s), get = key => $('[data-k="gw-' + key + '"]');
    const w = window.supplyTest, box = $('details.gw-supply'), result = $('.gw-supply-result');
    const text = result?.innerText || '', stale = result?.dataset.stale === 'true', block = Number(result?.dataset.height);
    return (${expr});
  })()`);
  const wait = async (expr, ms = 7000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(60)) {
      const value = await read(expr);
      if (value) return value;
    }
    throw Error('Timeout ' + expr + '\n' + await read(`JSON.stringify({ location:location.pathname,
      label:$('.gw-design h2')?.textContent, supply:box?.innerText, stale, w })`));
  };
  const tap = async key => {
    const sel = key.startsWith('!') ? key.slice(1) : '[data-k="gw-' + key + '"]';
    const query = '$(' + JSON.stringify(sel) + ')';
    await wait(`!!${query} && !${query}.disabled`);
    await read(`${query}.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})`);
    await read('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
    const pt = await wait(`(() => {
      const el = ${query}, r = el.getBoundingClientRect(), x = r.left + r.width/2, y = r.top + r.height/2;
      return el.contains(document.elementFromPoint(x,y)) && {x,y};
    })()`);
    if (view.mobile) {
      await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
      await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else for (const type of ['mousePressed','mouseReleased']) {
      await b.send('Input.dispatchMouseEvent', { type, ...pt, button: 'left', clickCount: 1 });
    }
  };
  const shot = async name => {
    const region = name === 'recipient' || name === 'request' ? 'box' : 'result || box';
    await read(`(${region}).scrollIntoView({block:'center',behavior:'instant'})`);
    await sleep(180);
    const width = await read('innerWidth');
    assert.ok(await read(`[$('.gw'),box,result].every(el=>!el || el.scrollWidth <= el.clientWidth+1)`), name + ' overflow ' + width);
    assert.ok(await read(`Array.from(box.querySelectorAll('summary,input,select,button,a')).every(el =>
      !el.offsetWidth || (el.offsetWidth >= 44 && el.offsetHeight >= 44))`), name + ' touch targets ' + width);
    if (process.env.STUDIO_WATCH_SHOTS) writeFileSync(process.env.STUDIO_WATCH_SHOTS + '/supply-' + name + '-' + width + '.jpg', await b.shot('jpeg',90));
  };
  const resize = async (width,height) => {
    await b.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor:1, mobile:true });
    await wait(`innerWidth === ${width} && innerHeight === ${height}`);
  };
  const checks = [];
  const verify = async () => {
    assert.deepEqual(await read('w.requests'), checks);
    assert.deepEqual(await read('w.forbidden'), []);
    assert.equal(await read('w.writes + __structs.txq.jobs.length'), 0);
    assert.doesNotMatch(await read('box?.innerText || ""'), /\b(?:0|12)-\d+|uguild|#\d+|Depot ID/);
    assert.deepEqual(b.problems, []);
  };
  const chooseYard = async (label, code = '') => {
    await read(`(() => {
      const el=get('depot-id'); el.focus(); el.value=Array.from(el.options).find(o => o.text === '${label}').value;
      el.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
    if (code) {
      await wait("document.activeElement === get('yard-code')");
      await b.send('Input.insertText', { text:code });
      await wait(`get('yard-code')?.value === '${code}'`);
    } else await wait(`get('depot-id')?.selectedOptions[0]?.text === '${label}' && get('yard-code').hidden`);
  };
  const open = async () => {
    await wait(`!!get('supply-open')`);
    if (!await read('box.open')) await tap('supply-open');
    await wait(`box.open && !!get('depot-id')`);
  };
  const enterId = async () => {
    await read(`get('supply').focus()`);
    for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', {
      type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13,
      text: type === 'keyDown' ? '\r' : undefined,
    });
  };
  const request = async (height, mode = 'ok') => {
    await open();
    await read(`Object.assign(w,{height:${height},mode:'${mode}'}), true`);
    if (!view.mobile && (height === 5000 || mode === 'delay')) await enterId();
    else await tap('supply');
    checks.push(mode === 'foreign' ? '/structs/fleet-depot/12-6' : single);
    await wait(mode === 'delay' ? `!!w.pending` : `w.settled === ${checks.length} && get('supply').getAttribute('aria-disabled') !== 'true'`);
    if (mode === 'ok' || mode === 'foreign') await wait(`block === ${height} && !stale`);
    await verify();
  };
  const abort = async (reason, change) => {
    const prior = await read('w.aborted');
    const height = 6000 + prior;
    await request(height, 'delay');
    if (!prior) {
      // A queued tap or repeated Enter during one pending check must
      // not start another read or cancel the one already in progress.
      await enterId();
      await enterId();
      await tap('supply');
      assert.equal(await read('w.aborted'), 0);
      await verify();
    }
    await change();
    await wait(`w.aborted === ${prior + 1}`, 2400);
    await read(`w.pending(), true`);
    await wait(`w.settled === ${checks.length}`);
    await sleep(120);
    assert.ok(!await read(`block === ${height}`), 'Late response replaced the panel after ' + reason);
    await verify();
  };
  const quantity = (text, n) => assert.match(text, new RegExp('(?:^|\\D)' + n + '(?=\\D|$)'));
  const canRequest = () => read(`!!result?.querySelector('[data-k=gw-request]')`);
  const sharing = () => read(`!!result?.querySelector('[data-k=gw-copy], [data-k=gw-post]')`);
  const noRequest = async () => {
    assert.equal(await canRequest(), false, 'Offered a request without confirmed bid capacity');
    assert.equal(await sharing(), false, 'Kept sharing an unavailable listing');
  };
  const sendRequest = async () => {
    assert.equal(await canRequest(), true);
    assert.equal(await sharing(), false, 'Sharing options appeared before the pilot requested them');
    await tap('!.gw-supply-result [data-k=gw-request]');
    await wait(`!!result.querySelector('[data-k=gw-copy]') && !!result.querySelector('[data-k=gw-post]')`);
    assert.match(await read('text'), /Request SAM Launcher at Sunward/);
    assert.deepEqual(await read('w.copies'), []);
    await shot('request');
    // Copy only, never post. Inspect the raw payload before any parser
    // could discard extra private fields or an obsolete price.
    await tap('!.gw-supply-result [data-k=gw-copy]');
    const url = await wait('w.copies[0]');
    const prefix = base + '/watch/report#brief=';
    assert.ok(url.startsWith(prefix));
    const encoded = url.slice(prefix.length);
    assert.match(encoded, /^[A-Za-z0-9_-]+$/);
    const wire = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    const at = wire[1].at;
    assert.ok(Number.isSafeInteger(at) && Math.abs(await read('Date.now()') - at) < 30000);
    assert.deepEqual(wire, [1, { role:'maker', at, layer:'air', hull:10, depot:'12-5' }]);
    assert.deepEqual(await read('w.copies'), [url]);
    assert.equal(await read('w.lists'), 0);
    await verify();
    return url;
  };
  const visibility = hidden => read(`(() => {
    Object.defineProperty(document,'hidden',{ value:${hidden}, configurable:true });
    Object.defineProperty(document,'visibilityState',{ value:'${hidden ? 'hidden' : 'visible'}', configurable:true });
    document.dispatchEvent(new Event('visibilitychange'));
  })()`);
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    await b.send('Page.navigate', { url: incoming || base + yard });
    const sam = `$('.gw-design h2')?.textContent === 'SAM Launcher'`;
    await wait(`!$('#boot') && ${sam} && !!get('supply-open')`, 30000);
    if (incoming) {
      await wait(`$('.gw-sender')?.textContent.includes('Escort request') && box.open && get('depot-id').value === '12-5'`);
      assert.equal(await read(`get('layer-air').getAttribute('aria-pressed')`), 'true');
      assert.equal(await read('result.dataset.height || ""'), '');
      assert.doesNotMatch(await read('text'), /guild tokens/);
      await noRequest();
      await shot('invitation');
      await verify();
      assert.equal(await read('w.lists'), 0);
      await request(5013, 'full');
      await wait(`!stale && block === 5013 && text.includes('2,100,000,000,000.000009 guild tokens')`);
      quantity(await read('text'), 42);
      assert.ok(await read("text.includes('Depot full')"));
      assert.doesNotMatch(await read('text'), /Since last check|1,400,000,000,000/);
      await noRequest();
      await shot('recipient');
      assert.deepEqual(await read('w.copies'), []);
      assert.equal(await read('w.lists'), 0);
      await verify();
      console.log('Fresh guest · only hull, layer, depot and time travelled. Full yard and changed price appeared after one explicit check.');
      return;
    }
    await open();
    assert.equal(await read(`get('depot-id').value`), '12-5');
    assert.deepEqual(await read("Array.from(get('depot-id').options, o=>o.text)"), ['Sunward','High Tide','Enter shipyard code…']);
    assert.ok(await read("get('yard-code').hidden"));
    assert.equal(await read('w.lists'), 0);
    await chooseYard('Enter shipyard code…','12-0');
    if (!await read(`get('supply').disabled`)) await tap('supply');
    await sleep(120);
    await wait(`get('supply').getAttribute('aria-disabled') !== 'true'`);
    await verify();
    if (view.mobile) await chooseYard('Sunward');
    else await chooseYard('Enter shipyard code…','12-5');
    await request(5000);
    const first = await read('text');
    assert.equal(await read("get('depot-id').selectedOptions[0].text"), 'Sunward');
    assert.ok(await read("get('yard-code').hidden"));
    assert.match(first, /Sunward/i);
    for (const token of ['SAM Launcher', 'UTC', '1,400,000,000,000.000001 guild tokens', '9,007,199,254.740977 guild tokens'])
      assert.ok(first.includes(token), 'Missing ' + token + ' in ' + first);
    quantity(first, 27);
    const offers = () => read(`Array.from(result.querySelectorAll('.gw-rounds section'),
      el => Array.from(el.childNodes,n => n.textContent).join(' '))`);
    const prices = await offers();
    assert.equal(prices.length, 2);
    quantity(prices[0], 13);
    quantity(prices[1], 11);
    assert.ok(prices[0].includes('1,400,000,000,000.000001 guild tokens'));
    assert.ok(prices[1].includes('9,007,199,254.740977 guild tokens'));
    assert.equal(await read(`!!get('source-9')`), false, 'Tank cannot counter Air');
    assert.equal(await read(`!!get('source-11')`), false, 'A posted price is not a fill');
    assert.equal(await read(`!!get('recent-12-5')?.offsetWidth`), false, 'A single check showed a depot switcher');
    await shot('first');
    const invitation = view.mobile ? await sendRequest() : undefined;
    // A different guild has its own currency and independent block history.
    // Earlier than #5000 is valid here. Neither currency permits comparison.
    await chooseYard('High Tide');
    await request(4995, 'foreign');
    const foreign = await read('text');
    assert.match(foreign, /High Tide/i);
    assert.ok(foreign.includes('0.001107 guild tokens'));
    assert.doesNotMatch(foreign, /Sunward|Since last check|[+−]\d/i);
    assert.equal(await read("get('recent-12-5').textContent"), 'Recall Sunward');
    await shot('foreign');
    await tap('recent-12-5');
    await wait(`get('depot-id').value === '12-5' && block === 5000 && text.includes('1,400,000,000,000.000001 guild tokens')`);
    await verify();
    await request(5006);
    const second = await read('text');
    quantity(second, 23);
    const updated = await offers();
    quantity(updated[0], 8);
    quantity(updated[1], 14);
    assert.ok(updated[0].includes('2,100,000,000,000.000009 guild tokens'));
    assert.ok(updated[1].includes('9,007,199,254.740989 guild tokens'));
    for (const n of ['Since last check','-4','-5','+3','+700,000,000,000.000008 guild tokens','+0.000012 guild tokens'])
      assert.ok(second.includes(n), 'Missing ' + n + ' in ' + second);
    assert.doesNotMatch(second, /High Tide/i);
    await shot('changed');
    await request(4999, 'older');
    await wait(`stale && block === 5006 && text.includes('2,100,000,000,000.000009 guild tokens') && !get('source-5')`);
    await noRequest();
    assert.equal(await read('w.lists'), 0, 'Watch fetched every depot');

    if (view.mobile) {
      await request(5008);
      for (const [width,height] of [[320,400],[568,320],[390,844]]) {
        await resize(width,height);
        await shot('read');
      }
      await tap('listing');
      await wait(`location.pathname.endsWith('/economy/depot/12-5-hull-10') && $('.fd-plan h3')?.textContent === 'SAM Launcher'`);
      assert.equal(await read(`$('.fd-yard').value`), '12-5');
      assert.equal(await read(`!!$('[data-k="depot:review"]')`), false);
      assert.ok(await read('w.lists > 0'));
      await tap('![data-k="depot:watch"]');
      await wait(`location.pathname.endsWith('${yard}') && ${sam}`);
      assert.equal(await read(`get('layer-air').getAttribute('aria-pressed')`), 'true');
      console.log('Phone · named yards, invalid code, two isolated currencies, cached switch, exact decimals, comparison, rotation, exact listing and Watch return passed.');
    } else {
      await request(5006, 'full');
      await wait("stale && text.includes('Conflicting') && block === 5006 && !get('source-5')");
      quantity(await read('text'), 23);
      await request(5006);
      assert.ok((await read('text')).includes('Since last check'));
      await request(5010);
      for (const mode of ['bad-fill','wrong-id','offline']) {
        await request(5011, mode);
        await wait(`stale && !get('source-5') && block === 5010`);
      }
      await shot('failed');
      await request(5012);
      await read('w.clock += 31000');
      // Repaint at the advanced time without hiding the tab. Hiding
      // independently expires the observation and is exercised below.
      await read(`get('depot-id').dispatchEvent(new Event('input',{bubbles:true}))`);
      await wait(`stale && !get('source-5') && block === 5012`);
      await noRequest();
      await shot('expired');
      await request(5013, 'full');
      await wait(`!stale && block === 5013`);
      await noRequest();
      quantity(await read('text'), 42);
      quantity((await offers())[0], 8);
      quantity((await offers())[1], 0);
      for (const [height, mode] of [[5014,'closed'],[5015,'unpowered']]) {
        await request(height, mode);
        await wait(`!stale && block === ${height}`);
        await noRequest();
        assert.equal(await read(`!!get('source-5') && !get('source-5').disabled`), false, mode + ' depot offered a hull');
        const blocked = await offers();
        assert.equal(blocked.length, 2);
        for (const side of blocked) quantity(side, 0);
      }
      await request(5016, 'missing');
      await wait(`!stale && block === 5016 && !!get('source-5')`);
      await noRequest();
      assert.equal(await read(`!!get('listing')`), false, 'Offered a nonexistent listing');
      assert.deepEqual(await offers(), []);
      await shot('missing');
      await tap('source-5');
      await wait(`$('.gw-design h2')?.textContent === 'Pursuit Fighter'`);
      await wait(`block === 5016 && !!get('listing') && text.includes('0.04 guild tokens')`);
      assert.equal(await read(`get('layer-air').getAttribute('aria-pressed')`), 'true');
      await verify();
      await tap('hull-10');
      await wait(sam);
      if (process.argv.includes('--timers')) {
        await request(5019);
        await read("get('listing').focus()");
        await wait("stale && block === 5019 && document.activeElement === get('listing') && !get('source-5')", 34000);
        await abort('timeout', () => wait("text.includes('Timed out')", 15000));
        await wait("stale && block === 5019");
        console.log('Real 30s expiry kept listing focus. Real 12s timeout aborted and rejected the late response.');
      }
      await request(5020);
      await abort('hide', () => visibility(true));
      await visibility(false);
      await wait(`block === 5020`);
      await abort('close', () => tap('supply-open'));
      await abort('yard change', () => chooseYard('High Tide'));
      await chooseYard('Sunward');
      await abort('ship switch', () => tap('hull-5'));
      await tap('hull-10');
      await wait(sam);
      await abort('layer switch', () => tap('layer-space'));
      await tap('hull-10');
      await wait(sam);
      await abort('leave yard', () => tap('!.gw-nav a[href$="/watch"]'));
      await wait(`location.pathname.endsWith('/watch') && !!$('.gw-post') && !box`);
      assert.equal(await read('w.lists'), 0);
      console.log('Desktop · stale/expired, duplicate fills, conflicting block, wrong ID, full/closing/unpowered, missing listing and alternate, Enter, repeat suppression and six cancellation paths passed.');
    }
    await verify();
    return invitation;
  } finally { await b.close(); }
}

const site = await serveSite();
try {
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(site.base).hostname), 'Use a local preview');
  const link = await check(site.base, { w: 390, h: 844, mobile: true });
  assert.ok(link);
  await check(site.base, { w: 320, h: 740, mobile: true }, link);
  await check(site.base, { w: 1440, h: 900 });
} finally { await site.close(); }
