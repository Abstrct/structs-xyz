/** Real gestures, isolated campaign library and simulated public reads.
 * Nothing leaves this local server. No commander or signing key is installed. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline } from './watchBrief.mjs';
import { scoutFixture } from './watchScout.mjs';

const shots = process.env.STUDIO_LIVING_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const site = await serveSite();
async function play(view) {
  const b = await openBrowser(view, { siteBase: site.base, reducedMotion: view.w < 400,
    init: '(' + offline + ')();(' + scoutFixture + ')();',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = expr => b.evaluate('(() => {const $=s=>document.querySelector(s),api=window.__structs,w=api?.screens().war,t=api?.screens().turn;return (' + expr + ');})()');
  const wait = async expr => {
    for (const end = Date.now() + 22000; Date.now() < end; await sleep(45)) {
      const result = await read(expr);
      if (result) return result;
    }
    throw Error(expr + ' waiting on ' + await read('document.body.innerText.slice(-850)') + '\n' + b.problems.join('\n'));
  };
  const tap = async key => {
    const el = '$(' + JSON.stringify(key) + ')';
    await wait(el + '?.offsetWidth && !' + el + '.disabled');
    await read(el + '.scrollIntoView({behavior:"instant",block:"center",inline:"nearest"})');
    const pt = await wait('(()=>{const el=' + el + ',r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return el.contains(document.elementFromPoint(x,y)) && {x,y}})()');
    if (view.mobile) {
      await b.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[pt] });
      await b.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
    } else for (const type of ['mousePressed','mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, ...pt, button:'left', clickCount:1 });
  };
  const set = async (k,v) => {
    const el = '$(".wt-' + k + '")';
    await wait(el + '?.isConnected');
    assert.equal(await read('(()=>{const e=' + el + '; e.value=' + JSON.stringify(v) + '; for(const t of ["input","change"])e.dispatchEvent(new Event(t));return e.value})()'), v);
  };
  const frame = async id => {
    await sleep(280);
    if (shots) writeFileSync(shots + '/' + id + '-' + view.w + '.jpg', await b.shot('jpeg', 92));
    const issues = await read(`Array.from(document.querySelectorAll('.wt-main,.wt-panel,.wt-dialog,.wt-dialog button,.wt-head button,.wt-deck button,.wt-panel button'))
      .filter(el => el.offsetWidth && (el.scrollWidth > el.clientWidth+1 || el.matches('button') &&
          (el.offsetHeight < 40 || el.offsetWidth < 40 || !el.textContent.trim() && !el.getAttribute('aria-label'))))
      .map(el=>[el.className,el.offsetWidth,el.offsetHeight,el.scrollWidth])`);
    assert.deepEqual(issues, [], id + ' touch size or overflow');
    assert.deepEqual(b.problems, []);
  };
  try {
    await b.send('Network.setBlockedURLs', {urls:['https://*','wss://*','ws://*']});
    await b.send('Page.navigate', {url:site.base + '/war/plan/2-42'});
    await wait("!$('#boot') && !!$('.wt-start')");
    await set('title','First Light');
    await set('goal','Get a new read on the flagship before our fleet leaves.');
    await tap('.wt-start');
    await tap('.wt-calls');
    await tap('.wt-raise');
    await set('author','Ana');
    await set('request','scout');
    await frame('raise');
    await tap('.wt-save');
    await wait('w.entry?.request==="scout" && !!$(".wt-distress")');
    await tap('.wt-calls');
    await frame('calls');
    await tap('.wt-task .wt-answer');
    await set('author','Mika');
    await tap('.wt-scan');
    await wait('!!$(".wt-detach")');
    await set('request','maker');
    await set('note','One slot left. Which escort can cover Space?');
    await tap('.wt-save');
    await wait('w.entry?.request==="maker" && !!w.entry.brief');
    await tap('.wt-distress');
    await tap('.wt-panel .wt-answer');
    await set('author','Tunde');
    await set('layer','space');
    await set('hull','3');
    await set('effect','confirmed');
    await set('request','pilot');
    assert.equal(await read('$(".wt-challenge").value'), 'escort');
    await set('note','I can fit a Starfighter. Can you hit the enemy flagship?');
    await frame('design');
    await tap('.wt-save');
    await wait('w.entry?.request==="pilot" && w.entry.turn?.startsWith("T")');
    await frame('beacon');
    await tap('.wt-panel .wt-answer');
    await wait('!!t?.stage?.ready && !!t.invite');
    assert.deepEqual(await read('[t.t.replay.units[1].type, t.t.replay.units[3].ambit]'), [3,'space']);
    await tap('[data-order="1"]');
    await tap('[data-tp="commit"]');
    await tap('[data-tp="skip"]');
    await wait('!!t.attempt && t.attempt.success');
    await tap('[data-tp="reply"]');
    await set('author','Sol');
    await set('effect','tested');
    await set('request','captain');
    await set('note','Confirmed a hit in the test. Should we risk the fleet?');
    await tap('.wt-save');
    await wait('w.entry?.request==="captain" && w.entry.choice===1');
    await tap('.wt-panel .wt-answer');
    await read('Object.assign(scoutWorld,{height:420,away:false,visitors:1})');
    await tap('.wt-scan');
    await wait('$(".wt-dialog").innerText.includes("Visitor slots")');
    await set('author','Ana');
    await set('call','hold');
    await set('effect','changed');
    await set('note','Hold. The shot works, but the last slot is gone.');
    await tap('.wt-save');
    await wait('w.op.entries.length===5 && !$(".wt-distress")');
    await tap('.wt-calls');
    await wait('!!$(".wt-board")');
    assert.equal(await read('document.querySelectorAll(".wt-answered").length'),4);
    await tap('.wt-board .wt-trace');
    await wait('!!$(".wt-trace-list")');
    assert.match(await read('$(".wt-trace-list").textContent'),/Ana.*Mika.*Tunde.*Sol.*Ana/);
    assert.match(await read('$(".wt-delta").textContent'),/Visitor slots/);
    await frame('decisions');
    await tap('.wt-compare');
    await wait('!!$(".wt-recap [data-success=true]")');
    await frame('trial');
    await tap('.wt-run');
    await wait('w.playing && w.thread?.length===5');
    await tap('.wt-next');
    await wait('w.entry.author==="Mika" && !w.playing');
    await tap('.wt-all');
    await wait('!w.thread && w.entry.author==="Mika"');
    await tap('.wt-share');
    const link = await wait('$(".wt-url")?.value');
    await read('void api.navigate(' + JSON.stringify('/war' + new URL(link).hash) + ')');
    await wait('w.preview && !!$(".wt-follow")');
    assert.equal(await read('w.op.entries[3].effect'), 'tested');
    assert.equal(await read('!!$(".wt-add,.wt-answer")'), false);
    assert.deepEqual(await read('[api.txq.jobs.length,api.wallet.accounts.length,scoutWorld.writes]'), [0,0,0]);
    assert.deepEqual(b.problems, []);
    console.log(view.w + '×' + view.h + ' · player call, fresh scan, exact escort trial, pilot reply, hold, debrief, playback and preview passed.');
  } finally { await b.close(); }
}
try {
  for (const view of [{ w:1440,h:900 },{ w:390,h:844,mobile:true },{ w:320,h:568,mobile:true },{ w:844,h:390,mobile:true },{ w:640,h:480 }]) {
    if (!process.env.STUDIO_LIVING_ONLY || process.env.STUDIO_LIVING_ONLY.split(',').includes(String(view.w))) await play(view);
  }
} finally { await site.close(); }
