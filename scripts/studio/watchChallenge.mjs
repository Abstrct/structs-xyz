/* Three fresh guests, two copied links and one UTC rollover. From the
 * repository root run node scripts/studio/watchChallenge.mjs with Node 22+
 * and Chrome. Optional STUDIO_DIST=dist and STUDIO_WATCH_SHOTS=studio/reports.
 * Clipboard, clock and public LCD reads are local fixtures. No wallet needed. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { tsImport } from 'tsx/esm/api';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { scoutFixture } from './watchScout.mjs';

Object.assign(process.env, { VITE_GRASS_URL: 'off', VITE_LCD_URL: 'https://fixture.invalid',
  VITE_RPC_URL: 'https://fixture.invalid', VITE_RPC_WS_URL: 'wss://fixture.invalid/websocket' });

const { dailyPatrol, PATROL_KEY, PATROL_XP, DAY } = await tsImport('../../src/game/watch/patrol.ts', import.meta.url);
const date = '2026-12-26', utc = Date.parse(date + 'T00:00:00Z');
const patrol = dailyPatrol(utc), tomorrow = dailyPatrol(utc + DAY);
const route = role => '/watch/' + role + '/relay1-' + patrol.day;
const site = await serveSite();

function offline(start) {
  const clock = Date.now, offset = start - clock();
  Date.now = () => clock() + offset;
  window.links = [];
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { links.push(text); } } });
  window.WebSocket = class extends EventTarget { close() {} };
  const local = window.fetch.bind(window);
  window.fetch = async (req, init) => {
    const url = new URL(req.url || req, location.href);
    if (url.origin === location.origin) return local(req, init);
    if (url.pathname.endsWith('/structs/guild')) return Response.json({ Guild: [{ id: '0-5' }, { id: '0-3' }] });
    if (url.pathname.includes('/txs')) return Response.json({ tx_responses: [], total: '0' });
    return Response.json({});
  };
}


async function guest(path, zone, start, view, run) {
  assert.ok(path.startsWith(site.base + '/watch/'));
  const b = await openBrowser(view, {
    siteBase: site.base, reducedMotion: true,
    init: '(' + offline + ')(' + start + ');(' + scoutFixture + ')();',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
  });
  const read = expr => b.evaluate(`(() => {
    const $ = sel => document.querySelector(sel), root = $('.watch-drill'), active = document.activeElement;
    const get = key => $('[data-k="' + key + '"]');
    return (${expr});
  })()`);
  const wait = async (expr, ms = 9000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(60)) {
      const value = await read(expr);
      if (value) return value;
    }
    throw Error(zone + ' waiting for ' + expr + '\n' + await read(`location.pathname + ' · ' +
      active.outerHTML.slice(0,90) + '\\n' + document.body.innerText.slice(-750)`));
  };
  const resize = async (width, height) => {
    await b.send('Emulation.setDeviceMetricsOverride', { width, height, mobile: true, deviceScaleFactor: 1 });
    await wait(`innerWidth === ${width} && innerHeight === ${height}`);
    await sleep(160);
  };
  const frame = async name => {
    assert.ok(await read(`[root, $('.gw')].every(e => !e || e.scrollWidth <= e.clientWidth + 1)`), name + ' overflow');
    assert.ok(await read(`Array.from(root?.querySelectorAll('button') || []).every(e =>
      !e.offsetWidth || (e.offsetWidth >= 44 && e.offsetHeight >= 44))`), name + ' undersized controls');
    if (!process.env.STUDIO_WATCH_SHOTS) return;
    if (await read('!!root')) await read(`root.scrollIntoView({ block: 'start', behavior: 'instant' })`);
    await sleep(240);
    const file = process.env.STUDIO_WATCH_SHOTS + '/challenge-' + name + '-' + await read('innerWidth') + '.jpg';
    writeFileSync(file, await b.shot('jpeg', 90));
  };
  const key = async (key, shift = false) => {
    for (const type of ['keyDown','keyUp']) await b.send('Input.dispatchKeyEvent', {
      type, key, code: key, modifiers: shift ? 8 : 0,
      windowsVirtualKeyCode: { Tab: 9, Enter: 13, ArrowRight: 39 }[key],
      text: key === 'Enter' && type === 'keyDown' ? '\r' : undefined,
    });
  };
  const press = async (name, target = `get(${JSON.stringify(name)})`) => {
    await wait(`!!${target} && !${target}.disabled`);
    if (!view.mobile) {
      const back = await read(`!!(active.compareDocumentPosition(${target}) & Node.DOCUMENT_POSITION_PRECEDING)`);
      for (let i = 0; i < 40 && !await read(`active === ${target}`); i++) await key('Tab', back);
      assert.ok(await read(`active === ${target}`), 'Tab did not reach ' + name);
      await key('Enter');
      return;
    }
    await read(`${target}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await read('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
    const point = await wait(`(() => {
      const el = ${target}, r = el.getBoundingClientRect(), x = r.left + r.width/2, y = r.top + r.height/2;
      return el.contains(document.elementFromPoint(x,y)) && {x,y};
    })()`);
    await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const clean = async (daily = false) => {
    const data = await read(`({
      xp: JSON.parse(localStorage.getItem('structs.record.v1'))?.xp || 0,
      ledger: JSON.parse(localStorage.getItem('${PATROL_KEY}') || '{}'),
      journal: Object.keys(localStorage).filter(k => k.startsWith('xyz.watch.v1:')),
      transactions: scoutWorld.writes + __structs.txq.jobs.length, scans: scoutWorld.reads,
    })`);
    assert.deepEqual(data, { xp: daily ? PATROL_XP : 0, ledger: daily ? { scout: patrol.day } : {},
      journal: [], transactions: 0, scans: 0 });
  };
  const stamps = () => read(`localStorage.getItem('xyz.watch.relay.v1')`);
  const archive = async (role, count, follow = false) => {
    const before = await stamps();
    await press('patrol-archive');
    await wait(`!!$('.wd-archive[open] a')?.offsetWidth`);
    const cases = await read(`Array.from(document.querySelectorAll('.wd-archive a'),
      a => ({ href: a.href, label: a.textContent, height: a.getBoundingClientRect().height }))`);
    assert.equal(cases.length, 7);
    for (let ago = 1; ago <= 7; ago++) {
      const d = dailyPatrol(utc + (1 - ago) * DAY);
      const row = cases.find(c => c.href === site.base + '/watch/' + role + '/relay1-' + d.day);
      assert.ok(row && row.label.includes(d.name), 'Missing archive case ' + d.name);
      assert.ok(row.label.includes((ago === 1 ? count : 0) + ' / 3'), row.label);
      assert.ok(row.height >= 44, 'Archive touch target ' + row.label);
    }
    assert.ok(await read(`[$('.gw'), $('.wd-archive')].every(el => el.scrollWidth <= el.clientWidth + 1)`), 'Archive overflow');
    if (process.env.STUDIO_WATCH_SHOTS && (follow || !count)) {
      await read(`$('.wd-archive').scrollIntoView({ block:'start', behavior:'instant' })`);
      await sleep(200);
      writeFileSync(process.env.STUDIO_WATCH_SHOTS + '/challenge-archive-' + await read('innerWidth') + '.jpg', await b.shot('jpeg', 90));
    }
    if (follow) {
      await press('yesterday', `$('.wd-archive a[href$="${route(role)}"]')`);
      await wait(`location.href === '${site.base + route(role)}'`);
    } else {
      await press('patrol-archive');
      // Chromium can retain layout metrics for descendants of a closed
      // native disclosure. Its open state controls visibility.
      await wait(`!$('.wd-archive').open`);
    }
    assert.equal(await stamps(), before, 'Viewing the archive changed practice stamps');
    await clean();
  };
  const exercise = async (role, relay = true, source = patrol) => {
    const drill = source[role];
    await wait(`!!get('${drill.id}-0') && !get('${drill.id}-0').disabled`);
    assert.equal(await read(`root.querySelector('h3').textContent`), drill.title);
    assert.equal(await read(`root.querySelector('.wd-brief').textContent`), drill.prompt);
    assert.deepEqual(await read(`Array.from(root.querySelectorAll('.wd-read strong'), e => e.textContent)`),
      drill.readings.map(r => r.value));
    assert.deepEqual(await read(`Array.from(root.querySelectorAll('.wd-before'), e => e.textContent)`),
      drill.readings.filter(r => r.before).map(r => r.before + ' → '));
    for (const [i, choice] of drill.calls.entries()) {
      assert.ok((await read(`get('${drill.id}-${i}').textContent`)).includes(choice.label));
    }
    assert.equal(await read(`!!$('.wd-report, .wd-hit, .wd-miss') || !!get('patrol-pass') || !!get('patrol-debrief')`), false);
    if (relay) {
      assert.equal(await read('location.href'), site.base + route(role));
      const text = await read('root.textContent');
      assert.match(text, /Patrol relay/i);
      assert.ok(text.includes(date + ' UTC'), text);
      const [city, prior] = role === 'maker' ? ['Manila','scout'] : ['Lagos','maker'];
      assert.equal(await read(`$('.wd-signal')?.textContent`), city + ' · ' + patrol.signal[prior]);
    }
  };
  const solve = async (role, retry = false) => {
    const { id, calls } = patrol[role], right = calls.findIndex(c => c.correct);
    assert.equal(calls.filter(c => c.correct).length, 1);
    if (retry) {
      const wrong = calls.findIndex(c => !c.correct);
      await press(id + '-' + wrong);
      await wait(`!!$('.wd-footer.retry')`);
      assert.ok((await read(`$('.wd-footer.retry').textContent`)).includes(calls[wrong].reason));
      assert.equal(await read(`!!$('.wd-report') || !!get('patrol-pass') || !!get('patrol-debrief')`), false);
      await clean();
      assert.equal(await stamps(), null, 'A miss earned a relay stamp');
      if (!view.mobile) {
        await wait(`active === get('patrol-maker-1')`);
        await key('ArrowRight');
        await wait(`active === get('patrol-maker-2')`);
      }
    }
    await press(id + '-' + right);
    // The pass link is offered immediately. Replay only mounts when the
    // daily storage lock has settled and the result actions are ready.
    await wait(`!!$('.wd-footer.success') && !!get('patrol-replay') &&
      !!get('${role === 'captain' ? 'patrol-debrief' : 'patrol-pass'}')`);
    assert.equal(await read(`!!$('.wd-report')`), false, 'Answer automatically opened the debrief');
    await clean(role === 'scout');
  };
  const copy = async next => {
    assert.deepEqual(await read('links'), [], 'Copied without a request');
    await press('patrol-pass');
    await wait(`links.length > 0`);
    const link = site.base + route(next);
    assert.deepEqual(await read('links'), [link], 'Link contained more than the next role and case');
    return link;
  };

  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*','wss://*'] });
    await b.send('Emulation.setTimezoneOverride', { timezoneId: zone });
    await b.send('Page.navigate', { url: path });
    await wait(`!$('#boot') && !!window.__structs && !!$('.watch-drill')`, 30000);
    assert.equal(await read(`matchMedia('(prefers-reduced-motion: reduce)').matches`), true);
    assert.equal(await read('Math.floor(Date.now()/86400000)'), Math.floor(start / DAY));
    await clean();
    assert.equal(await stamps(), null, 'Opening a station earned a relay stamp');
    const result = await run({ b, read, wait, frame, resize, press, exercise, solve, copy, clean, stamps, archive });
    assert.deepEqual(b.problems, []);
    return result;
  } catch (e) {
    if (process.env.STUDIO_WATCH_SHOTS) writeFileSync(process.env.STUDIO_WATCH_SHOTS + '/challenge-failure.jpg', await b.shot('jpeg', 90));
    throw e;
  } finally { await b.close(); }
}

async function challenge() {
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(site.base).hostname), 'Use a local preview');
  // Manila is already on the 27th. The ordinary daily still uses the
  // 26th UTC. Both links will be opened after the global reset.
  const maker = await guest(site.base + '/watch/scout/patrol', 'Asia/Manila', utc + 23.5 * 3600000,
    { w: 390, h: 844, mobile: true }, async ({ read, exercise, frame, solve, copy, press, clean, stamps }) => {
      assert.equal(await read('new Date(Date.now()).getDate()'), 27);
      await exercise('scout', false);
      await frame('scout');
      await solve('scout', true);
      await frame('pass');
      const link = await copy('maker');
      await press('patrol-next');
      await exercise('maker', false);
      await clean(true);
      assert.equal(await stamps(), null, 'A daily clear also stamped a relay');
      console.log('Manila · daily', patrol.name, patrol.day, '· only the scout earned', PATROL_XP, 'XP.');
      return link;
    });

  const captain = await guest(maker, 'Africa/Lagos', utc + DAY + 10 * 60000,
    { w: 1440, h: 900 }, async ({ b, read, wait, exercise, frame, press, solve, copy, clean, stamps, archive }) => {
      await exercise('maker');
      await archive('maker', 0);
      await read('window.oldPage = true');
      await b.send('Page.reload', { ignoreCache: true });
      await wait(`!window.oldPage && !$('#boot') && !!get('patrol-maker-0')`, 30000);
      await exercise('maker');
      await frame('maker');
      await solve('maker', true);
      const stamp = await stamps();
      assert.ok(stamp);
      await archive('maker', 1);
      const link = await copy('captain');
      await press('patrol-replay');
      await exercise('maker');
      await solve('maker');
      await archive('maker', 1);
      await press('patrol-next');
      await exercise('captain');
      await archive('captain', 1);
      assert.equal(await stamps(), stamp, 'Replay or navigation changed practice stamps');
      await clean();
      assert.deepEqual(await read('links'), [link]);
      console.log('Lagos · old case survived reset, reload, keyboard retry, replay and local handoff. No credit.');
      return link;
    });

  await guest(captain, 'America/Recife', utc + DAY + 45 * 60000,
    { w: 320, h: 400, mobile: true }, async ({ read, wait, exercise, frame, resize, solve, press, clean, stamps, archive }) => {
      assert.equal(await read('new Date(Date.now()).getDate()'), 26);
      await exercise('captain');
      await frame('captain');
      await resize(568, 320);
      await exercise('captain');
      await solve('captain', true);
      const stamp = await stamps();
      assert.ok(stamp);
      await frame('landscape');
      await press('patrol-debrief');
      await wait(`!!$('.wd-report') && !!get('patrol-hull')`);
      const lines = await read(`Array.from(root.querySelectorAll('.wd-report li'), e => e.textContent)`);
      assert.equal(lines.length, 3);
      for (const [i, role] of ['scout','maker','captain'].entries()) {
        assert.ok(lines[i].includes(patrol.debrief[role]), role + ' report is for a different case');
      }
      assert.equal(await read(`$('.wd-verdict h3').textContent`), patrol.debrief.verdict);
      assert.equal(await read(`!!$('.wd-team.earned')`), false);
      await clean();
      await frame('report');
      await resize(320, 400);
      await frame('report');
      await resize(390, 844);
      await frame('report');
      // A phone may deny both clipboard APIs. Let the real copyText
      // handler try both and verify its manual prompt receives only a URL.
      await read(`(() => {
        window.attempts = [];
        navigator.clipboard.writeText = async () => {
          attempts.push('clipboard');
          throw new DOMException('Clipboard denied', 'NotAllowedError');
        };
        document.execCommand = command => { attempts.push(command); return false; };
        window.prompt = (_, value) => { attempts.push(value); return null; };
      })()`);
      await press('patrol-pass');
      await wait('attempts.length >= 3');
      assert.deepEqual(await read('attempts'), ['clipboard', 'copy', site.base + route('scout')]);
      assert.equal(await read('location.href'), captain);
      assert.ok(await read(`!!$('.wd-report') && !document.querySelector('textarea[readonly]')`));
      await clean();
      console.log('Denied clipboard access offered the Scout link in the manual copy prompt.');
      await press('patrol-hull');
      const yard = '/watch/maker/' + patrol.debrief.layer + '-' + patrol.debrief.hull.typeId;
      await wait(`location.pathname.endsWith('${yard}') && !!$('.gw-design h2')`);
      assert.equal(await read(`$('.gw-design h2').textContent`), patrol.debrief.hull.label);
      await clean();
      console.log('Recife · retry, 320 px, landscape, three matching dispatches and', yard, 'passed. No credit.');

      // A forged version, impossible date or broken token cannot become
      // field work or silently swap in the ordinary daily exercise.
      for (const suffix of ['relay2-' + patrol.day, 'relay1-' + (tomorrow.day + 1), 'relay1-18261', 'relay1-xyz']) {
        await read(`void __structs.navigate('/watch/captain/${suffix}')`);
        await wait(`location.pathname.endsWith('${suffix}') && !!get('patrol-today') && $('.gw-body').textContent.includes('Patrol unavailable')`);
        assert.equal(await read(`!!$('.wd-choice, .gw-lookup, .gw-design, .gw-results, [data-k=gw-scan]')`), false);
      }
      await frame('unavailable');
      await press('patrol-today');
      await wait(`location.pathname.endsWith('/watch/captain/patrol')`);
      await exercise('captain', false, tomorrow);
      await resize(320, 400);
      await archive('captain', 1, true);
      await exercise('captain');
      assert.equal(await stamps(), stamp, 'Reopening yesterday changed practice stamps');
      assert.deepEqual(await read('links'), []);
      await clean();
      console.log('Invalid versions, dates and token rejected. Today’s exercise opened with a clean service record.');
      console.log('Seven prior UTC cases, separate stamps per guest, replay and return to Glass Reef passed.');
    });
}

try { await challenge(); } finally { await site.close(); }
