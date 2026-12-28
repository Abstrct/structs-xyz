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
    init:`{ const Socket=WebSocket; (${offline})(); const Offline=WebSocket;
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
    await press('.hl-drawer [aria-label="Live console"]');
    await until("location.pathname.endsWith('/ops/health') && $('.ops-nav') && !document.body.classList.contains('helion-mode')");
    assert.deepEqual(b.problems,[]);
  } finally {
    await b.close();
  }
}
try {
  for (const view of [{w:844,h:390,mobile:true},{w:390,h:844,mobile:true},{w:1366,h:820}]) {
    await fly(view);
    console.log('Helion passed at '+view.w+' × '+view.h);
  }
} finally { await site.close(); }
