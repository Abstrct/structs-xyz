/** Real pointer / keyboard / touch, local campaign storage, no chain or wallet. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline } from './landfall.mjs';

const site = await serveSite();
const dir = process.env.STUDIO_HELION_SHOTS;
if (dir) mkdirSync(dir, { recursive:true });
const order = id => '[data-order="' + id + '"]';
async function fly(view) {
  const b = await openBrowser(view, { siteBase:site.base, reducedMotion:!!view.mobile,
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
    init:`{ const Socket=WebSocket; (${offline})(); const Offline=WebSocket;
      if (location.origin===${JSON.stringify(site.base)}) localStorage.setItem("structs.muted","1");
      window.WebSocket=class extends Socket {
        constructor(url,...args) { if(new URL(url).host!==location.host) return new Offline(); super(url,...args); }
      };
    }` });
  const read = code => b.evaluate('(()=>{const $=s=>document.querySelector(s);return (' + code + ')})()');
  async function until(code) {
    for (let end=Date.now()+20000; Date.now()<end; await sleep(45)) {
      const value = await read(code).catch(()=>false);
      if (value) return value;
    }
    throw Error(code+' on '+await read('document.body.innerText.slice(0,500)')+'\n'+b.problems.join('\n'));
  }
  async function press(sel) {
    const point = await until(`(()=>{const el=$(${JSON.stringify(sel)});if (!el) return;
      el.scrollIntoView({block:'nearest'});const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return el.contains(document.elementFromPoint(x,y)) && {x,y}})()`);
    await pressAt(point);
  }
  async function pressAt(point) {
    if (view.mobile) {
      await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else {
      for (const type of ['mousePressed','mouseReleased']) {
        await b.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
      }
    }
  }
  async function frame(name) {
    await until("!$('#boot') && $('.helion') && !$('.hl-pass')");
    // Pins start at (0, 0). Wait for the renderer's first projection,
    // which can take several frames on a software GPU.
    await until("[...document.querySelectorAll('.hl-display .hl-pin')].every(el=>el.style.transform)");
    await sleep(dir ? 930 : view.mobile ? 75 : 340);
    const issues = await read(`[...document.querySelectorAll('.hl-display button:not([hidden]),.hl-dock,.hl-sub,.hl-synopsis')].flatMap(e=>{
      const r=e.getBoundingClientRect();
      if(!r.width) return [];
      const outside=r.x< -1 || r.y< -1 || r.right>innerWidth+1 || r.bottom>innerHeight+1;
      const clipped=e.scrollWidth>e.clientWidth+2 || e.scrollHeight>e.clientHeight+2;
      const covered=e.matches('button') && !e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      return outside||clipped||covered ? [[e.className,e.textContent.slice(0,32),Math.round(r.x),Math.round(r.y),outside,clipped,covered]]:[];
    })`);
    if (dir) writeFileSync(dir+'/'+view.w+'-'+name+'.jpg',await b.shot('jpeg',92));
    assert.doesNotMatch(await read("$('.helion').innerText"),/\bslot\s*\d+\b/i);
    assert.deepEqual(issues,[],view.w+' '+name+' '+JSON.stringify(issues));
  }
  const play = async ids => { for (const id of ids.split(' ')) await press(order(id)); };
  const load = async ()=>{
    await b.send('Page.navigate',{url:site.base+'/helion'});
    await until("!$('#boot') && $('.hl-start')");
  };
  try {
    await b.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await load();
    await frame('title');
    assert.equal(await read("$('.hl-start').textContent"),'Practice');
    assert.equal(await read("$('.hl-live').textContent"),'Watch live');
    assert.doesNotMatch(await read("$('.hl-cover').innerText"),/console/i);
    await press('.hl-drill');
    await until("$('.helion').dataset.mode==='practice'");
    await frame('practice');
    await play('space');
    assert.match(await read("$('.hl-dock p').textContent"),/Longshot/);
    assert.equal(await read("$('.hl-choice').dataset.order"),'change','the primary action avoids a known loss');
    assert.match(await read("$('[data-order=move]').textContent"),/Take the hit/);
    assert.equal(await read("$('.hl-pin[data-anchor=fit]').textContent"),'LandLongshot');
    await frame('preview');
    await play('move');
    assert.match(await read("$('.hl-dock h2').textContent"),/lost/);
    await play('yard');
    await frame('command-pad');
    await press('[data-anchor="fleet"]');
    await play('plan-1 commit-build');
    await frame('replacement');
    await play('retry water');
    assert.equal(await read("$('.hl-choice').dataset.order"),'move','breaking the lock makes the move primary');
    await play('move');
    assert.match(await read("$('.hl-dock h2').textContent"),/saved/);
    await frame('saved');
    await play('twin water');
    assert.match(await read("$('.hl-dock p').textContent"),/Leviathan/);
    assert.equal(await read("$('.hl-choice').dataset.order"),'change','Leviathan changes the safe choice');
    await frame('leviathan');
    await play('change land move yard');
    await frame('berth');
    // Click the glowing empty pier itself, clear of its DOM label.
    await pressAt(await until(`(()=>{
      const world=window.__structs.screens().helion.world, p=world.project('mine');
      for (const offset of [10,15,20,25,30]) {
        const x=Math.round(p.x), y=Math.round(p.y-offset);
        if (document.elementFromPoint(x,y)===$('.hl-world') && world.pick(x,y,['mine'])==='mine') return {x,y};
      }
    })()`));
    await play('plan-14');
    await frame('blueprint');
    assert.match(await read("$('.hl-dock h2').textContent"),/Lasersword/);
    await play('commit-build');
    await frame('built');
    assert.equal(await read("window.__structs.txq.jobs.length"),0);
    assert.equal(await read("window.__structs.screens().helion.world.mine.root.visible"),true);
    assert.equal(await read("localStorage.getItem('structs.helion.log.v1')"),null);
    await press('[aria-label="Done"]');
    if (view.w===320) {
      await press('.hl-drill');
      await until("$('.helion').dataset.mode==='practice'");
      await press('[aria-label="Skip"]');
      await press('.hl-drill');
      await until("$('.helion').dataset.mode==='practice'");
      await press('[aria-label="Enlist"]');
      await until("!!$('.su-droid')");
      assert.deepEqual(b.problems,[]);
      return;
    }
    if (view.mobile) await press('.hl-story-start');
    else await b.evaluate("document.querySelector('.hl-story-start').focus()");
    if (!view.mobile) for (const type of ['keyDown','keyUp']) await b.send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await until("$('.helion').dataset.stage==='wake'");
    await frame('wake');
    await press('[data-anchor="rig"]');
    await until("$('.helion').dataset.lens==='rig'");
    await play('return');
    await press('[aria-label="Crew"]');
    assert.equal(await read("document.querySelectorAll('.hl-message').length"),4);
    await press('[aria-label="Close"]');
    await play('trace free');
    await frame('proof');
    await play('auto');
    await frame('chart');
    await play('ana test-sam');
    await frame('trial');
    await play('dive report sail');
    await frame('battle');
    if (view.h<540) { assert.deepEqual(b.problems,[]); return; }
    await play('guard hold hold follow');
    await frame('pending');
    await b.send('Page.navigate',{url:'about:blank'});
    await load();
    await until("$('.hl-story-start').textContent.includes('Continue')");
    assert.equal(await read("$('.hl-start').textContent"),'Continue');
    await press('.hl-story-start');
    await play('confirm');
    await frame('receipt');
    await play('later preview explore');
    await frame('rill');
    await play('extractor');
    await frame('end');
    await play('log');
    await press('[data-voyage="0"]');
    await play('next branch');
    await press('.hl-drawer .hl-row');
    await until("$('.helion').dataset.stage==='contact'");
    await play('free auto ana test-sam report sail fire');
    await frame('breach');
    await play('replace resume');
    assert.match(await read("$('.hl-ore').textContent"),/^0/);
    await press('.hl-menu');
    assert.doesNotMatch(await read("$('.hl-drawer').innerText"),/console/i);
    await press('.hl-drawer [aria-label="Watch live"]');
    await until("location.pathname.endsWith('/live') && $('.voyage') && !document.body.classList.contains('helion-mode')");
    assert.deepEqual(b.problems,[]);
  } finally {
    await b.close();
  }
}
try {
  for (const view of [{w:320,h:568,mobile:true},{w:844,h:390,mobile:true},{w:390,h:844,mobile:true},{w:1366,h:820}]) {
    await fly(view);
    console.log('Helion passed at '+view.w+' × '+view.h);
  }
} finally { await site.close(); }
