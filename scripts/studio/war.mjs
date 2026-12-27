import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline } from './watchBrief.mjs';
import { scoutFixture } from './watchScout.mjs';
import { gestures } from './warGestures.mjs';

const shots = process.env.STUDIO_WAR_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const site = await serveSite();
async function run(view) {
  const b = await openBrowser(view, { siteBase: site.base, reducedMotion: !!view.mobile,
    init: '(' + offline + ')();(' + scoutFixture + ')();Object.defineProperty(navigator,"clipboard",{value:{writeText: async s=>window.copied=s}});',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = expr => b.evaluate('(() => {const $=s=>document.querySelector(s),api=window.__structs,t=api?.screens().turn,w=api?.screens().war;return (' + expr + ');})()');
  const wait = async (expr, ms = 15500) => {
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
    await read('$(' + sel + ').scrollIntoView({block:"center",inline:"nearest"})');
    const pos = await wait('(() => {const el=$(' + sel + '),r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2; return el.contains(document.elementFromPoint(x,y)) && {x,y};})()');
    await point(pos);
  };
  const change = (key,value) => read('(()=>{const el=$(' + JSON.stringify(key) + ');el.value=' + JSON.stringify(value) +
    ';for(const kind of ["input","change"])el.dispatchEvent(new Event(kind));return el.value})()');
  const frame = async label => {
    await sleep(380);
    if (shots) writeFileSync(shots + '/' + label + '-' + view.w + '.jpg', await b.shot('jpeg', 92));
    const issues = await read(`Array.from(document.querySelectorAll('.wt-main,.wt-panel,.wt-dialog,.wt-dialog button,.wt-head button,.wt-deck button,.wt-panel button'))
      .filter(el=>el.offsetWidth && (el.scrollWidth > el.clientWidth+1 || el.matches('button') && (el.offsetHeight<40 || el.offsetWidth<40)))
      .map(el=>[el.className,el.offsetWidth,el.offsetHeight,el.scrollWidth])`);
    assert.deepEqual(issues, [], label + ' ' + view.w + ' touch size or overflow');
    assert.deepEqual(b.problems, []);
  };
  const goto = path => read('void api.navigate(' + JSON.stringify(path) + ')');
  try {
    await b.send('Network.setBlockedURLs', {urls:['https://*','wss://*','ws://*']});
    await b.send('Page.navigate', {url:site.base + '/war'});
    await wait("!$('#boot') && w?.chart?.sky.image?.width && !!$('.wt-play')", 26000);
    await sleep(500);
    await frame('nightfall');
    if (process.env.STUDIO_WAR_PORTRAITS) return;
    await gestures(b, !!view.mobile);
    await wait('w.index===0');
    await tap('.wt-next');
    await wait('w.index===1');
    await tap('.wt-rewind');
    await wait('w.index===0 && w.playing');
    await tap('.wt-rewind');
    await wait('!w.playing');
    await tap('.wt-world[data-world="sim-5"]');
    await wait("!!$('.wt-test')");
    await frame('escort');
    await tap('.wt-world[data-world="sim-1"]');
    await wait("!!$('.wt-play')");
    await tap('.wt-play');
    await wait('!!t?.stage?.ready && t?.invite?.choice===0');
    await tap('[data-order="1"]');
    await tap('commit');
    await tap('skip');
    await wait('!!t.attempt && t.attempt.success');
    await tap('reply');
    await wait("!!$('.wt-author')");
    await change('.wt-author', 'Echo');
    await change('.wt-note', 'One ship made the difference.');
    await frame('reply');
    await tap('.wt-save');
    await wait('w.op.entries.length===6 && !$(".wt-dialog")');
    assert.deepEqual(await read('[w.entry.author,w.entry.parent,w.entry.choice,w.entry.turn]'), ['Echo','blackbox',1,'intercept']);
    await tap('.wt-parent');
    await wait('w.entry.id==="blackbox"');
    await tap('.wt-replies');
    await wait('w.entry.author==="Echo"');
    await tap('.wt-crew');
    assert.match(await wait('$(".wt-dialog")?.innerText'),/Echo/i);
    await tap('.wt-close');
    await tap('.wt-new');
    await change('.wt-title','Dawn Patrol');
    await change('.wt-goal','Find an opening on Helion.');
    await change('.wt-mode','network');
    await change('.wt-planet','2-42');
    await tap('.wt-cycle');
    await frame('create');
    await tap('.wt-start');
    await wait('w.op.title==="Dawn Patrol" && w.world==="2-42"');
    await tap('.wt-add');
    await tap('.wt-scan');
    await wait('!!$(".wt-detach")');
    await frame('scan');
    await tap('.wt-save');
    await wait('!!w.entry?.brief');
    await frame('observation');
    // New public events light up the world without entering the story.
    await read('void api.store.push({kind:"attack",tone:"enemy",text:"Incoming volley",planetId:"2-42",height:402,hash:"A".repeat(64)})');
    await wait('!!$(".wt-world.wt-active")');
    await tap('.wt-detail');
    await tap('.wt-activity');
    await wait('!!$(".wt-witness")');
    assert.match(await read('$(".wt-dialog").innerText'),/Incoming volley/);
    await tap('.wt-close');
    assert.equal(await read('w.op.entries.length'),1);
    const report = await read('w.entry.brief');
    await goto('/war' + report);
    await tap('.wt-attach');
    await wait('!!$(".wt-detach")');
    await tap('.wt-close');
    // Compare an updated scan against the first dispatch. No data is
    // written until the scout chooses to log the result.
    await read('Object.assign(scoutWorld,{height:420,away:false,visitors:1})');
    await tap('.wt-add');
    await tap('.wt-dialog [data-role="scout"]');
    await tap('.wt-scan');
    await wait('$(".wt-dialog").innerText.includes("Visitor slots")');
    await frame('changes');
    await tap('.wt-close');
    assert.equal(await read('w.op.entries.length'),1);
    await tap('.wt-add');
    await wait('!!$(".wt-hull")');
    await change('.wt-planet','2-99');
    await change('.wt-note','Escort ready at the yard.');
    await tap('.wt-save');
    await wait('!!w.entry?.hull');
    await tap('.wt-add');
    await wait('!!$(".wt-call")');
    await change('.wt-note','Hold until the fleet returns.');
    await tap('.wt-save');
    await wait('w.entry.call==="hold"');
    await tap('.wt-add');
    await tap('.wt-dialog [data-role="pilot"]');
    await change('.wt-drill','crossfire');
    await tap('.wt-save');
    await wait('w.entry.turn==="crossfire"');
    await tap('.wt-share');
    await tap('.wt-copy');
    const link = await wait('window.copied');
    assert.ok(link.startsWith(site.base + '/war#op='));
    await tap('.wt-close');
    await b.send('Page.reload',{ignoreCache:true});
    await wait('!$("#boot") && w?.op?.title==="Dawn Patrol" && w?.entry?.turn==="crossfire"');
    await goto('/war#op=bad');
    await wait('!!$(".wt-browse")');
    await goto('/war' + new URL(link).hash);
    await wait('w.preview && !!$(".wt-follow")');
    await tap('.wt-follow');
    await tap('.wt-dialog .wt-follow');
    await wait('!w.preview && w.op.entries.length===4');
    await tap('.wt-library');
    await tap('.wt-archive');
    await wait('w.op.closed && !$(".wt-add")');
    await tap('.wt-library');
    await tap('.wt-archive');
    await wait('!w.op.closed && !!$(".wt-add")');
    await goto('/war/plan/2-42');
    await wait('$(".wt-planet")?.value==="2-42"');
    assert.deepEqual(await read('[api.txq.jobs.length,api.wallet.accounts.length,scoutWorld.writes]'), [0,0,0]);
    assert.deepEqual(b.problems, []);
    console.log(view.w + '×' + view.h + ' · chart controls, playable handoff, four stations, scan, share, reload, merge and archive passed');
  } finally { await b.close(); }
}
try {
  for (const view of [{w:1440,h:900},{w:390,h:844,mobile:true},{w:320,h:568,mobile:true},{w:844,h:390,mobile:true},{w:640,h:480}]) {
    if (process.env.STUDIO_WAR_ONLY && !process.env.STUDIO_WAR_ONLY.split(',').includes(String(view.w))) continue;
    await run(view);
  }
} finally { await site.close(); }
