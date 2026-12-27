/** Real input through the guest exercise, local save and War Table handoff.
 * STUDIO_LIVING_SHOTS captures each station in an isolated profile. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser, PAD_STUB, padPress, serveSite, sleep } from './cdp.mjs';
import { offline } from './watchBrief.mjs';

const shots = process.env.STUDIO_LIVING_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const site = await serveSite();

async function check(view, path, ending) {
  const { w, h, mobile, pad } = view;
  const b = await openBrowser(view, {
    siteBase: site.base, reducedMotion: w < 700,
    init: (pad ? PAD_STUB : '') + ';(' + offline + ')();',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
  });
  const read = expr => b.evaluate('(() => {const $=s=>document.querySelector(s),active=document.activeElement;return (' + expr + ')})()');
  const wait = async expr => {
    for (const end = Date.now() + 24000; Date.now() < end; await sleep(50)) {
      const value = await read(expr);
      if (value) return value;
    }
    throw Error('Waiting for ' + expr + ' on ' + await read('document.body.innerText.slice(0,800)') + '\n' + b.problems.join('\n'));
  };
  const press = async key => {
    for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', {
      type, key, code: key, windowsVirtualKeyCode: key === 'Enter' ? 13 : key === 'Tab' ? 9 : Number(key) + 48,
      text: key === 'Enter' && type === 'keyDown' ? '\r' : undefined,
    });
  };
  const tap = async selector => {
    const pt = await wait('(()=>{const e=$(' + JSON.stringify(selector) + ');if(!e||e.disabled)return;' +
      'e.scrollIntoView({block:"nearest"});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;' +
      'return e.contains(document.elementFromPoint(x,y)) && {x,y}})()');
    await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
    await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const activate = async selector => {
    if (mobile) return tap(selector);
    const match = 'active.matches(' + JSON.stringify(selector) + ')';
    for (let i = 0; i < 40 && !await read(match); i++) {
      if (pad) await padPress(b, 'R');
      else await press('Tab');
    }
    await wait(match);
    if (pad) await padPress(b, 'A');
    else await press('Enter');
  };
  const frame = async i => {
    await wait("!$('#boot') && $('.sun-sky')?.naturalWidth && $('.sunrise')?.dataset.stage===" + JSON.stringify(String(i)));
    await sleep(shots ? 650 : 260);
    const issues = await read(`Array.from(document.querySelectorAll('.sun-deck,.sunrise button,.sunrise input')).filter(e =>
      e.offsetWidth && (!e.matches('input') && e.scrollWidth > e.clientWidth + 1 ||
      e.matches('button,input') && (e.offsetWidth < 40 || e.offsetHeight < 40 || !e.innerText && !e.getAttribute('aria-label'))))
      .map(e=>[e.outerHTML.slice(0,100),e.offsetWidth,e.offsetHeight,e.scrollWidth])`);
    assert.deepEqual(issues, [], 'Sunrise ' + w + ' · ' + i);
    if (shots) writeFileSync(shots + '/sunrise-' + w + '-' + i + '.jpg', await b.shot('jpeg', 92));
  };
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    await b.send('Page.navigate', { url: site.base + '/sunrise' });
    for (const [i, choice] of path.entries()) {
      if (i === 2 && w === 390) {
        await b.send('Page.navigate', { url: 'about:blank' });
        await b.send('Page.navigate', { url: site.base + '/sunrise' });
      }
      await frame(i);
      const selector = '[data-sun-choice="' + choice + '"]';
      assert.equal(await read("$('[data-sun=confirm]').disabled"), true);
      if (mobile || pad) await activate(selector);
      else await press(String(choice + 1));
      await wait('$(' + JSON.stringify(selector) + ').getAttribute("aria-pressed")==="true"');
      if (mobile) await tap('[data-sun=confirm]');
      else if (pad) await padPress(b, 'A');
      else await press('Enter');
    }
    await frame(4);
    assert.equal(await read("$('.sun-stage h1').textContent"), ending);
    if (w === 320) {
      await tap('[data-sun-retry="3"]');
      await wait("$('.sunrise')?.dataset.stage==='3'");
      await tap('[data-sun-choice="1"]');
      await tap('[data-sun=confirm]');
      await wait("$('.sunrise')?.dataset.stage==='4'");
      assert.equal(await read("$('.sun-stage h1').textContent"), 'Fleet safe');
    }
    await activate('[data-sun=export]');
    await wait("!!$('.war .wt-answer') && location.pathname.endsWith('/next')");
    assert.deepEqual(await read(`(() => {
      const { op, entry } = window.__structs.screens().war;
      return [op.entries.length, entry.world, entry.request, entry.choice, entry.turn === op.entries[2].turn];
    })()`), [5, path[0] ? 'sim-3' : 'sim-2', 'pilot', path[2], true]);
    assert.deepEqual(b.problems, []);
    console.log('Black Sunrise · ' + w + '×' + h + ' · ' + (pad ? 'gamepad' : mobile ? 'touch' : 'keyboard') + ' · ' + ending);
  } finally { await b.close(); }
}

try {
  await check({ w: 1440, h: 900 }, [0, 2, 1, 0], 'Approach clear');
  await check({ w: 640, h: 480, pad: true }, [1, 1, 2, 0], 'Approach clear');
  await check({ w: 390, h: 844, mobile: true }, [0, 0, 1, 1], 'Fleet safe');
  await check({ w: 812, h: 390, mobile: true }, [1, 1, 2, 1], 'Window missed');
  await check({ w: 320, h: 568, mobile: true }, [0, 1, 0, 0], 'Sortie denied');
} finally { await site.close(); }
