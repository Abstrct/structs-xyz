/** Isolated desktop and touch decisions, slow motion, comparisons and a
 * shared simulator exchange. Synthetic inputs, no external messages. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline } from './landfall.mjs';

const shots = process.env.STUDIO_TURN_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const site = await serveSite();
async function run(view) {
  const b = await openBrowser(view, { siteBase: site.base, reducedMotion: !!view.mobile,
    init: '(' + offline + ')();Object.defineProperty(navigator,"clipboard",{value:{writeText: async s=>window.copied=s}});',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = expr => b.evaluate('(() => {const $=s=>document.querySelector(s),api=window.__structs,t=api?.screens().turn,s=api?.screens().sim;return (' + expr + ');})()');
  const wait = async (expr, ms = 9500) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(45)) {
      const x = await read(expr);
      if (x) return x;
    }
    throw Error(expr + ' waiting on ' + await read('document.body.innerText.slice(0,600)') + '\n' + b.problems.join('\n'));
  };
  const point = async pos => {
    if (view.mobile) {
      await b.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[pos] });
      await b.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
    } else for (const type of ['mousePressed','mouseReleased'])
      await b.send('Input.dispatchMouseEvent', {type, ...pos, button:'left',clickCount:1});
  };
  const tap = async k => {
    const sel = JSON.stringify(k.startsWith('.') || k.startsWith('[') ? k : '[data-tp="' + k + '"]');
    await wait('$(' + sel + ')?.offsetWidth && !$(' + sel + ').disabled');
    await read('$(' + sel + ').scrollIntoView({block:"nearest"})');
    const pos = await wait('(() => {const el=$(' + sel + '),r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2; return el.contains(document.elementFromPoint(x,y)) && {x,y};})()');
    await point(pos);
  };
  const frame = async label => {
    await sleep(220);
    if (shots) writeFileSync(shots + '/' + label + '-' + view.w + '.jpg', await b.shot('jpeg', 92));
    const issues = await read(`Array.from(document.querySelectorAll('.tp-layout,.tp-actions,.tp-list,.tp-dock,.tp-layout a,.tp-layout button'))
      .filter(el=>el.offsetWidth && (el.scrollWidth > el.clientWidth+1 || el.matches('a,button') && (el.offsetHeight<40 || el.offsetWidth<40)))
      .map(el=>[el.className, el.offsetWidth,el.offsetHeight,el.scrollWidth])`);
    assert.deepEqual(issues, [], label + ' ' + view.w + ' touch size or overflow');
    assert.equal(await read("$('.tp-layout').scrollHeight <= $('.tp-layout').clientHeight+1"), true, label + ' ' + view.w + ' requires scrolling');
    assert.deepEqual(b.problems, []);
  };
  try {
    await b.send('Network.setBlockedURLs', {urls:['https://*','wss://*','ws://*']});
    await b.send('Page.navigate', {url:site.base + '/turn'});
    await wait("!$('#boot') && !!t?.stage?.ready && t.stage.sky.image?.width", 26000);
    await sleep(950);
    await frame('last-light');
    assert.equal(await read("$('.tp-commit').disabled"), true);
    await point(await read('t.stage.view.screenOf(t.t.choices[0].target)'));
    await wait("t.picked===0 && !t.attempt");
    await tap('commit');
    await wait('!!t.playing');
    await tap('pause');
    await wait('t.paused');
    await tap('speed');
    await wait('t.slow');
    await tap('pause');
    await wait("!!$('.tp-retry')", 16000);
    assert.equal(await read('t.attempt.success'), false);
    await tap('retry');
    for (const [id, order] of [['intercept',1],['riptide',0],['crossfire',2]]) {
      await wait('t.t.code === "' + id + '" && !t.busy && !!t.stage?.ready');
      if (id !== 'intercept') await frame(id);
      await tap('[data-order="' + order + '"]');
      await tap('commit');
      if (id === 'intercept') {
        await tap('speed');
        await sleep(680);
        await frame('guard');
        await wait("!!$('.tp-retry')");
      } else await tap('skip');
      await wait("!!$('.tp-retry')");
      assert.equal(await read('t.attempt.success'), true);
      await frame(id + '-result');
      await tap('original');
      await wait("t.playing==='original' && !t.busy");
      await tap('skip');
      await wait("!!$('.tp-ours')");
      assert.equal(await read("$('.tp-original').getAttribute('aria-pressed')"), 'true');
      await tap('share');
      await tap('copy');
      await wait('window.copied === "' + site.base + '/turn/' + id + '"');
      if (id === 'intercept') {
        await frame('share');
        await tap('post');
        await wait("!$('.tp-post').disabled");
        assert.equal(await read("!!$('.confirm-back')"), false);
      }
      await tap('back');
      if (id !== 'crossfire') await tap('next');
    }
    assert.deepEqual(await read('[api.txq.jobs.length, api.wallet.accounts.length, api.empire.players.size]'), [0,0,0]);
    await b.send('Page.navigate', {url:site.base + '/turn#play=T1.Rbad'});
    await wait("!!$('.tp-error')");
    await tap('restart');
    await wait('!!t?.stage?.ready');
    assert.equal(await read("document.querySelectorAll('.tp-chapters .solved').length"), 3);
    console.log(view.w, 'Three turning points, replay and handoff passed.');
  } finally { await b.close(); }
}
try {
  const groups = [[{ w:320,h:568,mobile:true },{ w:844,h:390,mobile:true }],
    [{ w:1440, h:900 },{ w:390, h:844, mobile:true },{ w:640,h:480 }]];
  for (const group of groups) await Promise.allSettled(group.map(run)).then(results => {
    const failures = results.filter(r=>r.status==='rejected');
    if (failures.length) throw new AggregateError(failures.map(f=>f.reason));
  });
} finally { await site.close(); }
